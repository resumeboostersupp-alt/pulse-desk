// earn7's tests of its scripts (2026-12-31), run from the scripts/**/*.test.mjs part of package.json's "test" script. All on
// made-up companies, prices and sentences; no request.
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";
import { companies as companiesOf, differences, readOne } from "./earn6-count.mjs";
import { END, madeCompanies, writeMade } from "./earn6-made.mjs";
import * as K from "./earn7-kept.mjs";
import * as Y from "./earn7-ready.mjs";
import { FIGURE_KEYS } from "../src/lib/trends/figures.ts";
import * as F from "./earn7-forecast.mjs";
import { forecastLabel, keptSentences } from "../src/lib/trends/earn7-results.ts";
import { saidIn, saidIn2 } from "../src/lib/trends/words.ts";

const root = fileURLToPath(new URL("..", import.meta.url)), tmp = () => mkdtempSync(join(tmpdir(), "earn7-"));
const run = (...a) => spawnSync(process.execPath, ["--experimental-strip-types", join(root, "scripts/earn7-turns.mjs"), ...a], { cwd: root, encoding: "utf8", env: { ...process.env, EARN7_GO: "" } });
const child = (file) => { const env = { ...process.env, NODE_OPTIONS: `${process.env.NODE_OPTIONS ?? ""} --import ${JSON.stringify(join(root, "scripts/no-real-fetch.mjs")).slice(1, -1)}`.trim() }; delete env.NODE_TEST_CONTEXT; return spawnSync(process.execPath, ["--experimental-strip-types", "--test", file], { cwd: root, encoding: "utf8", env, maxBuffer: 64 * 1024 * 1024 }); };
export const SUITE = ["src/lib/filings/forms.server.test.ts", "src/lib/filings/forecast-label.test.ts"];
for (const file of SUITE) test(`earn7 suite: ${file}`, () => { const r = child(file); assert.equal(r.status, 0, (r.stdout ?? "").slice(-4000)); });

test("do turns pay: two programs written apart agree on a made-up market with an effect put in; the real count refuses without the word", () => {
  const dir = tmp(), first = join(dir, "first.json"), second = join(dir, "second.json");
  assert.equal(run("made", "both", "11", dir).status, 0); assert.equal(run("try", dir, first).status, 0);
  execFileSync("python3", ["-I", join(root, "scripts/earn7-second.py"), "try", dir, dir, second]);
  const c = run("check", first, second); assert.equal(c.status, 0, c.stdout + c.stderr); const d = JSON.parse(c.stdout.split("\n")[0]); assert.equal(d.differences, 0); assert.ok(d.events > 1500 && d.cells === 24);
  assert.equal(JSON.parse(readFileSync(first, "utf8")).main.word, "turns tell something");
  const no = run("score", dir, dir, join(dir, "real.json")); assert.notEqual(no.status, 0); assert.match(no.stderr + no.stdout, /EARN7_GO/);
});

/** earn6's made-up companies with the figures no older store held put in the shape of ?trends=part. */
function kept(cos) {
  return cos.filter((c) => c.fx.length).map((c) => {
    const by = new Map(); for (const [day, end, name, v] of c.fx) { if (!by.has(end)) by.set(end, [day, end, {}, FIGURE_KEYS.map(() => null)]); by.get(end)[3][FIGURE_KEYS.indexOf(name)] = v; }
    return { cik: c.cik, symbol: c.symbol, rows: [...by.values()] };
  });
}
test("the kept figures: both programs read the site's own shape, agree, and an older store's figure stands before a kept one", () => {
  const dir = tmp(), made = madeCompanies(), z = (n, rows) => writeFileSync(join(dir, `${n}-0000.jsonl.gz`), gzipSync(rows.map((r) => JSON.stringify(r)).join("\n") + "\n")); writeMade(dir, made); z("fx", [{ cik: "999", rows: [] }]);
  // a second value for figures the history holds already: it must change nothing
  const ft = kept(made); ft.push({ cik: "1", symbol: "MADE1", rows: made[0].fh.map((r) => [r[0], r[1], { Other: 5e9 }, [1e9, ...Array(8).fill(null)]]) }); z("ft", ft);
  const cos = companiesOf(dir); cos.delete("999"); const first = Object.fromEntries([...cos].map(([k, c]) => [k, readOne(c)]));
  execFileSync("python3", ["-I", join(root, "scripts/earn6-second.py"), dir, join(dir, "second.json")]); const second = JSON.parse(readFileSync(join(dir, "second.json"), "utf8")); delete second["999"];
  assert.deepEqual(differences(first, second).differences, []);
  for (const c of made) for (const [key, want] of Object.entries(c.truth)) assert.deepEqual(first[c.cik][key].turns.map((t) => [t[0], t[1]]), want.map((t) => [t[0], END(t[1])]), `${c.note} (${key})`);
  assert.throws(() => Y.figures(dir, "2026-12-31", () => null), /waits for 1000/);
  const r = Y.figures(dir, "2026-12-31", () => null, 3); assert.equal(r.check.differences, 0); const out = JSON.parse(readFileSync(join(dir, "count.json"), "utf8")); assert.deepEqual(Object.keys(out.readings), ["stock", "owed", "due", "capex"]);
  const sheet = JSON.parse(readFileSync(join(dir, "by-hand.json"), "utf8")); assert.ok(sheet.length >= 4); assert.ok(sheet.every((x) => x.inThePaper === null && !/^202[34]/.test(x.inventory?.filed ?? "")));
});
test("fetching page by page: only in the reading minutes, stops at a refusal, and never prints or loses a page", async () => {
  const dir = tmp(), key = join(dir, "k"); writeFileSync(key, "made-up\n"); process.env.SITE = "https://site.example"; process.env.SECRET_FILE = key;
  const seen = [], got = [], get = async (u, o) => { seen.push([u, o.headers.authorization]); return Response.json(seen.length < 3 ? { next: `c${seen.length}`, companies: [seen.length] } : { next: null, companies: [3] }); };
  assert.equal(await Y.pages("trends", (p) => got.push(...p.companies), get, () => true), 3); assert.deepEqual(got, [1, 2, 3]); assert.equal(seen[1][0], "https://site.example/api/jobs?trends=part&after=c1"); assert.equal(seen[0][1], "Bearer made-up");
  await assert.rejects(Y.pages("words", () => {}, get, () => false), /reading minutes/); await assert.rejects(Y.pages("words", () => {}, async () => new Response("", { status: 429 }), () => true), /429/); await assert.rejects(Y.pages("words", () => {}, async () => Response.json({ ok: false, error: "off" }), () => true), /off/);
  assert.ok(Y.inWindow(Date.UTC(2026, 0, 1, 5, 33))); assert.ok(!Y.inWindow(Date.UTC(2026, 0, 1, 5, 12)));
});
test("the first lot: groups, halves, two a company, closed years out, and the share found is weighed by what each group was drawn from", () => {
  const says = { demand: "Demand for our products decreased during the quarter", near: "Our customers are mostly farms", other: "The weather was mild" };
  const rows = Array.from({ length: 600 }, (_, i) => ({ cik: String(i % 300), kind: i % 2 ? "annual" : "quarterly", rows: [{ a: `made-${i}`, form: "10-Q", filed: i % 10 === 9 ? "2024-02-01" : "2026-02-01", said: [{ section: "1A", text: `${says[["demand", "near", "other"][i % 3]]}, case ${i}.` }, { section: "WARN", text: "left out" }] }] }));
  const text = rows.map((r) => JSON.stringify(r)).join("\n"), all = K.sentencesOf(text), lot = K.lotOf(all), ids = [...lot.work, ...lot.aside], by = new Map(all.map((p) => [p.id, p]));
  assert.equal(all.length, 540); assert.deepEqual([lot.drawn.demand, lot.drawn.near, lot.drawn.other, lot.drawn.backlog], [30, 60, 40, 0]); assert.equal(new Set(ids).size, 130); assert.equal(lot.work.length, 65); assert.deepEqual(K.lotOf([...all].reverse()), lot);
  const n = {}; for (const id of ids) n[by.get(id).cik] = (n[by.get(id).cik] ?? 0) + 1; assert.ok(Object.values(n).every((k) => k <= 2));
  const items = [{ id: "a", sentence: says.demand }, { id: "b", sentence: says.near }], clear = new Map([["a", ["demand"]], ["b", ["demand"]]]);
  assert.equal(K.foundInAll(items, clear, { demand: 1, near: 3 }, (s) => saidIn(s).map((x) => x.subject)).demand, 0.25); assert.ok(Math.abs(K.low90(18, 20) - 0.739) < 0.003);
});
test("version 2 of the finders: a list of risks or pay for the people it has is not news; version 1 is unchanged", () => {
  const is = (f, s) => f(s).filter((x) => x.happened).map((x) => x.subject);
  assert.deepEqual(is(saidIn2, "The increase was due to a $5 million increase in personnel costs."), []); assert.deepEqual(is(saidIn, "The increase was due to a $5 million increase in personnel costs."), ["hiring"]);
  assert.deepEqual(is(saidIn2, "The increase was due to increased headcount."), ["hiring"]); assert.deepEqual(is(saidIn2, "Sales fell on lower sales volumes and favorable pricing."), ["demand", "prices"]); assert.deepEqual(is(saidIn2, "We define adjusted profit as profit excluding severance."), []); assert.deepEqual(is(saidIn2, "We cut jobs and recorded severance."), ["layoffs"]);
});
test("the stored judgings: the verdicts follow from their own counts, and what passed is one finder and one label", () => {
  for (const [r, name, least, right, found] of [[keptSentences, "subject", 12, 0.85, 0.7], [forecastLabel, "label", F.LOT.least, F.LOT.right, F.LOT.found]]) for (const rows of Object.values(r.versions)) for (const x of rows) assert.equal(x.verdict, x.there < least ? "too few to tell" : x.taken && x.right / x.taken >= right && x.right / x.there >= found ? "passed" : "did not pass", x[name]);
  assert.deepEqual(keptSentences.versions.v2.filter((x) => x.verdict === "passed").map((x) => x.subject), ["layoffs"]); assert.deepEqual(forecastLabel.versions.fw2.filter((x) => x.verdict === "passed").map((x) => x.label), ["raised"]);
});
test("the forecast lot: one release a company, the left-out ones left out, a disagreement is unclear", () => {
  const line = (cik, a, text, filed = "2026-05-01") => JSON.stringify({ cik, kind: "results", rows: [{ a, filed, said: [{ section: "From the results release, on its forecast", text }] }] });
  const all = F.releasesOf([line("1", "a", "Acme raises its guidance."), line("1", "b", "Acme reaffirms its guidance."), line("2", "c", "Bolt cut its outlook."), line("3", "d", "Old.", "2024-05-01")].join("\n"), new Set(["c"])); assert.equal(all.length, 1); assert.equal(all[0].cik, "1");
  const items = [{ id: "x", sentence: "Acme raises its guidance." }, { id: "y", sentence: "Acme raises its outlook." }], r = F.judge(items, { x: "raised", y: "raised" }, { x: "raised", y: "none" }, { old: F.oldRule }, { RAISED: 2 }); assert.deepEqual(r.unclear, ["y"]); assert.equal(r.versions.old[0].right, 1); assert.throws(() => F.clean({ read: { x: "up" } }, ["x"]));
});
