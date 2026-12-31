// The revenue-growth history run on the deployed server (revgrowth-history.ts, revgrowth-history.server.ts,
// revgrowth-zip.server.ts). The claim these tests hold the code to (research/revgrowth-design.md section 9): reading a
// data-set file once, keeping compact packs, folding them a group of companies at a time and merging gives the SAME
// decision rows, in the same order, bit for bit, as the script's own fold, and so the same results file. On made-up
// files only: no SEC host is contacted, and no real outcome is looked at.
import { closeAfter } from "./test-pglite.ts";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import type { Sql } from "./db.ts";
import { mulberry32 } from "./harness.ts";
import { monthEndBack } from "./revgrowth-fsds.ts";
import { FilePacker, PARTS, fileNames, foldFile, foldPacks, mergeRows, newPanel, newState, packFromJson, packToJson, panelRows, partOf, progressText, rowsFromJson, rowsToJson, scoreAndWrite, type Pack } from "./revgrowth-history.ts";
import { RESULTS_KEY, readHistoryResults, readHistoryState, revgrowthProgress, runRevgrowthHistory, setMissingRule, setRevgrowthMode, purgeRevgrowthStore, storedRows } from "./revgrowth-history.server.ts";
import { eachLine, makeZip, zipMembers } from "./revgrowth-zip.server.ts";

const SUB = "adsh\tcik\tname\tsic\tafs\tform\tperiod\tfy\tfp\tfiled\taccepted";
const NUM = "adsh\ttag\tversion\tcoreg\tddate\tqtrs\tuom\tvalue\tfootnote";
const compact = (d: string) => d.replace(/-/g, "");
type FileLines = { sub: string[]; num: string[] };

/**
 * Made-up data-set files, in the SEC's layout, with every awkward case the fold has a rule for: restated comparatives,
 * amended filings, two filings accepted at the same second that disagree, an accession number repeated in the next
 * file, two revenue tags in one filing, tags outside the revenue list ahead of the revenue lines, a company's own tag,
 * a segment line, forms that are not kept, companies that stop filing and companies with no revenue at all.
 */
function madeUpFiles(seed: number, companies: number, quarters: number): Map<string, FileLines> {
  const rnd = mulberry32(seed);
  const gauss = () => Math.sqrt(-2 * Math.log(1 - rnd())) * Math.cos(2 * Math.PI * rnd());
  const subs: Array<{ file: string; accepted: string; line: string }> = [];
  const nums = new Map<string, string[]>();
  const fileOf = (accepted: string) => `${accepted.slice(0, 4)}q${Math.floor((Number(accepted.slice(5, 7)) - 1) / 3) + 1}`;
  const numTo = (file: string, line: string) => (nums.get(file) ?? nums.set(file, []).get(file)!).push(line);
  const endOf = (i: number) => monthEndBack("2012-03-31", -3 * i);
  for (let k = 0; k < companies; k++) {
    const cik = String(1000 + k * 7);
    const afs = k % 3 === 0 ? "4-NON" : k % 3 === 1 ? "1-LAF" : "";
    const rev: number[] = [];
    let level = 4e6 * Math.exp(1.2 * gauss());
    let g = 0.03 * gauss();
    for (let i = 0; i < quarters; i++) { g = 0.75 * g + 0.02 * gauss() + 0.002; level *= Math.exp(g + 0.04 * gauss()); rev.push(Math.round(level)); }
    const n = k % 11 === 2 ? Math.min(quarters, 20) : quarters;
    for (let i = 0; i < n; i++) {
      const end = endOf(i);
      const fq = (i % 4) + 1;
      const form = fq === 4 ? "10-K" : "10-Q";
      const adsh = `${cik.padStart(10, "0")}-${String(12 + Math.floor(i / 4))}-${String(i).padStart(6, "0")}`;
      const accepted = new Date(Date.parse(`${end}T16:05:00Z`) + (35 + (k % 20)) * 86_400_000 + k * 1000).toISOString().replace("T", " ").slice(0, 19) + ".0";
      const file = fileOf(accepted);
      const sub = (a: string, f: string, acc: string) => [a, cik, `Company ${cik}`, "3674", afs, f, compact(end), "", "", compact(acc.slice(0, 10)), acc].join("\t");
      subs.push({ file, accepted, line: sub(adsh, form, accepted) });
      const val = (j: number) => (k % 7 === 3 && j === i - 4 && i >= 8 ? Math.round(rev[j] * 1.05) : rev[j]);
      const ytd = (j: number) => { let s = 0; for (let m = j - (j % 4); m <= j; m++) s += val(m); return s; };
      const line = (a: string, tag: string, e: string, q: number, v: number, version = "us-gaap/2020", coreg = "") => [a, tag, version, coreg, compact(e), String(q), "USD", String(v), ""].join("\t");
      const out: string[] = [];
      if (k % 2 === 0) out.push(line(adsh, "InventoryNet", end, 0, 12345 + i)); // a kept tag outside the revenue list, first
      if (k % 13 !== 4) {
        const push = (e: string, q: number, v: number) => {
          if (k % 3 === 0) out.push(line(adsh, "Revenues", e, q, v + 1)); // the second tag in the list: must lose to the first
          out.push(line(adsh, k % 3 === 0 ? "RevenueFromContractWithCustomerExcludingAssessedTax" : "Revenues", e, q, v));
        };
        if (fq === 4) { push(end, 4, ytd(i)); if (i >= 4) push(endOf(i - 4), 4, ytd(i - 4)); }
        else { push(end, 1, val(i)); if (fq > 1) push(end, fq, ytd(i)); if (i >= 4) { push(endOf(i - 4), 1, val(i - 4)); if (fq > 1) push(endOf(i - 4), fq, ytd(i - 4)); } }
      }
      out.push(line(adsh, "Revenues", end, 1, 999, "us-gaap/2020", "Sub Co")); // a co-registrant's line
      out.push(line(adsh, "Revenues", end, 1, 777, `${adsh.slice(0, 10)}-12-000001`)); // the company's own tag
      // Two filings accepted in the same second that state the same period differently: the tie is broken by which
      // filing first had a kept fact of ANY series (here the twin's inventory line, ahead of the first filing's lines).
      if (k % 17 === 5 && fq !== 4) {
        const twin = `${adsh}T`;
        subs.push({ file, accepted, line: sub(twin, "10-Q/A", accepted) });
        numTo(file, line(twin, "InventoryNet", end, 0, 5));
        for (const l of out) numTo(file, l);
        numTo(file, line(twin, "Revenues", end, 1, Math.round(rev[i] * 0.9)));
      } else for (const l of out) numTo(file, l);
      // An amended report three weeks later with a changed figure.
      if (k % 5 === 1 && fq !== 4 && i % 6 === 2) {
        const acc2 = new Date(Date.parse(accepted.replace(" ", "T").replace(".0", "Z")) + 21 * 86_400_000).toISOString().replace("T", " ").slice(0, 19) + ".0";
        const amend = `${adsh}A`;
        subs.push({ file: fileOf(acc2), accepted: acc2, line: sub(amend, "10-Q/A", acc2) });
        numTo(fileOf(acc2), line(amend, "Revenues", end, 1, Math.round(rev[i] * 1.02)));
      }
      // The same accession number listed again in the next quarter's file, with one more fact.
      if (k % 19 === 6 && i % 5 === 1) {
        const later = new Date(Date.parse(accepted.replace(" ", "T").replace(".0", "Z")) + 92 * 86_400_000).toISOString().replace("T", " ").slice(0, 19) + ".0";
        subs.push({ file: fileOf(later), accepted: later, line: sub(adsh, form, later) });
        numTo(fileOf(later), line(adsh, "Revenues", end, fq === 4 ? 4 : 1, Math.round(rev[i] * 1.01)));
      }
      // A form that is not kept, with a fact that must be ignored.
      if (i % 9 === 0) {
        subs.push({ file, accepted, line: [`${adsh}K`, cik, `Company ${cik}`, "3674", afs, "8-K", compact(end), "", "", compact(accepted.slice(0, 10)), accepted].join("\t") });
        numTo(file, line(`${adsh}K`, "Revenues", end, 1, 1));
      }
    }
  }
  const files = new Map<string, FileLines>();
  for (const s of subs.sort((a, b) => (a.accepted < b.accepted ? -1 : a.accepted > b.accepted ? 1 : 0))) (files.get(s.file) ?? files.set(s.file, { sub: [SUB], num: [NUM] }).get(s.file)!).sub.push(s.line);
  for (const [file, lines] of nums) (files.get(file) ?? files.set(file, { sub: [SUB], num: [NUM] }).get(file)!).num.push(...lines);
  return new Map([...files.entries()].sort((a, b) => (a[0] < b[0] ? -1 : 1)));
}

async function scriptFold(files: Map<string, FileLines>) {
  const panel = newPanel();
  for (const [name, f] of files) await foldFile(panel, name, f.sub, f.num);
  return { panel, ...panelRows(panel) };
}

function packFold(files: Map<string, FileLines>, parts: number) {
  const names = [...files.keys()];
  const packs: Pack[] = [];
  let panelEnd = "";
  let odd = 0;
  names.forEach((name, i) => {
    const p = new FilePacker(name, i);
    for (const l of files.get(name)!.sub) p.subLine(l);
    for (const l of files.get(name)!.num) p.numLine(l);
    // Through the stored form and back, as the server keeps them.
    for (const pack of p.packs(parts)) packs.push(packFromJson(packToJson(pack)));
    if (p.panelEnd > panelEnd) panelEnd = p.panelEnd;
    odd += p.oddAdsh;
  });
  const groups = Array.from({ length: parts }, (_, part) => rowsFromJson(rowsToJson(foldPacks(packs.filter((p) => p.part === part), names, panelEnd))));
  return { ...mergeRows(groups), panelEnd, odd };
}

test("packs folded a group at a time give the script's rows, in the script's order, bit for bit", async () => {
  const files = madeUpFiles(5, 90, 40);
  const a = await scriptFold(files);
  assert.ok(a.rows.length > 2000, `${a.rows.length} rows`);
  assert.ok(a.rows.some((r) => r.cls === "ok" && r.grew != null && r.yd != null && r.x));
  assert.ok(a.rows.some((r) => r.attrition) && a.stopped > 0, "a company that stopped filing is in the made-up history");
  for (const parts of [PARTS, 5, 1]) {
    const b = packFold(files, parts);
    assert.equal(b.panelEnd, a.panel.panelEnd);
    assert.equal(b.odd, 0);
    assert.equal(b.companies, a.companies);
    assert.equal(b.stopped, a.stopped);
    assert.equal(b.rows.length, a.rows.length);
    // deepStrictEqual compares every number with Object.is: the same doubles, the same order.
    assert.deepStrictEqual(b.rows, a.rows);
  }
  // And therefore the same results file, to the character.
  const b = packFold(files, PARTS);
  const names = [...files.keys()];
  const at = "2026-12-09T00:00:00.000Z";
  const one = scoreAndWrite({ rows: a.rows, files: names, missing: [], companies: a.companies, stopped: a.stopped }, at, "here");
  const two = scoreAndWrite({ rows: b.rows, files: names, missing: [], companies: b.companies, stopped: b.stopped }, at, "here");
  assert.equal(two.text, one.text);
  assert.match(one.text, /export const revgrowthResults = \{/);
  assert.equal(one.results.status, "scored");
  assert.equal(one.lines.a.verdict, "too few to tell", "a made-up history this small can never pass");
});

test("a stored number reads back as the same double, including the values JSON cannot hold", () => {
  const x = Float64Array.from([0.1 + 0.2, -0, NaN, Infinity, -Infinity, 1e-320, Math.PI, 0, 0, 0, 0, 0]);
  const rows = [{ firstSeq: 3, cik: "9", stopped: true, rows: [{ cik: "9", t: "2015-02-09T16:05:00Z", cls: "ok" as const, small: true, x, grow: -0, band: 2, pace: "mixed" as const, grew: 1 as const, z: NaN, nextGrowth: 1 / 3, keptPace: 0 as const, knownAt: "2015-05-09T16:05:00Z", attrition: false, yd: null, zd: null, knownAtD: null }] }];
  assert.deepStrictEqual(rowsFromJson(rowsToJson(rows)), rows);
});

test("every company lands in one group, and the groups are of similar size", () => {
  const count = new Array(PARTS).fill(0);
  for (let i = 1; i <= 8000; i++) count[partOf(String(i * 37))]++;
  assert.ok(Math.min(...count) > 150 && Math.max(...count) < 350, count.join(","));
  assert.equal(partOf("320193"), partOf("320193"));
});

test("the file list runs from 2012q1 to the newest quarter that has ended", () => {
  const names = fileNames(new Date("2026-12-09T03:00:00Z"));
  assert.equal(names[0], "2012q1");
  assert.equal(names[names.length - 1], "2026q3");
  assert.equal(names.length, 59);
  assert.equal(fileNames(new Date("2027-01-01T00:00:00Z")).pop(), "2026q4");
});

test("a zip's members are read line by line, deflated or stored, with either line ending", async () => {
  const sub = ["a\tb", "1\t2", "3\t4"].join("\r\n") + "\r\n";
  const num = Array.from({ length: 20_000 }, (_, i) => `line ${i}\tvalue ${i * 7}`).join("\n");
  const zip = await makeZip([{ name: "readme.htm", text: "<p>x</p>" }, { name: "num.txt", text: num }, { name: "sub.txt", text: sub, store: true }]);
  assert.deepEqual(zipMembers(zip).map((m) => [m.name, m.method]), [["readme.htm", 8], ["num.txt", 8], ["sub.txt", 0]]);
  const got: string[] = [];
  assert.equal(await eachLine(zip, "sub.txt", (l) => got.push(l)), 3);
  assert.deepEqual(got, ["a\tb", "1\t2", "3\t4"]);
  const lines: string[] = [];
  await eachLine(zip, "num.txt", (l) => lines.push(l));
  assert.equal(lines.length, 20_000);
  assert.equal(lines[19_999], "line 19999\tvalue 139993");
  await assert.rejects(eachLine(zip, "pre.txt", () => undefined), /no pre\.txt/);
  await assert.rejects(eachLine(Buffer.from("not a zip at all, just words long enough"), "sub.txt", () => undefined), /not a zip/);
  await assert.rejects(eachLine(zip, "sub.txt", () => { throw new Error("stop here"); }), /stop here/);
});

test("the progress sentence says where the run stands", () => {
  assert.match(progressText(null), /not been switched on/);
  const s = { ...newState(), on: true, files: ["2012q1", "2012q2", "2012q3"], done: { "2012q1": { filings: 1, facts: 1, bytes: 1, ms: 1 } } };
  assert.match(progressText(s), /1 of 3 files stored \(2012q1 to 2012q1\)\. Not scored yet/);
  assert.match(progressText({ ...s, failures: { "2012q2": { n: 5, last: "answered 503" } } }), /2012q2 has not been readable 5 times \(answered 503\)/);
  assert.match(progressText({ ...s, stage: "panel", partsDone: [0, 1] }), /2 of 32 groups done/);
  assert.match(progressText({ ...s, stage: "ready", panel: { companies: 2, stopped: 0, rows: 1234, ms: 5 } }), /1,234 company-quarters .* scored next, once/);
  assert.match(progressText({ ...s, on: false }), /switched off just now/);
  assert.equal(progressText(s, "Scored on 5 company-quarters."), "Scored on 5 company-quarters.");
});

// ------------------------------------------------------------------ the step, against an in-memory Postgres

async function memoryDb(): Promise<Sql> {
  const { PGlite } = await import("@electric-sql/pglite");
  const pg = closeAfter(new PGlite());
  for (const f of ["0003_kv.sql", "0076_revgrowth_store.sql"]) await pg.exec(readFileSync(new URL(`../../migrations/${f}`, import.meta.url), "utf8"));
  const run = async <T,>(text: string, params: unknown[]) => (await pg.query<T>(text, params)).rows;
  const sql = (async <T,>(strings: TemplateStringsArray, ...values: unknown[]) => {
    let text = strings[0];
    values.forEach((_, i) => (text += `$${i + 1}${strings[i + 1]}`));
    return run<T>(text, values);
  }) as Sql;
  sql.query = <T,>(text: string, params: unknown[] = []) => run<T>(text, params);
  return sql;
}

const REGISTER = async () => ["a-keeps-growing", "b-keeps-pace", "c-next-quarter-range", "d-year-ahead"].map((x) => ({ id: `2026-12-08-revgrowth-${x}-history`, claim: "made up for the test" }));

test("the step gathers a file a pass, lists an unpublished file as missing, retries a failed one, and scores once", async () => {
  process.env.SEC_CONTACT = "Pulse Desk test tester@example.com"; // a made-up contact for the test process; no request leaves it
  const sql = await memoryDb();
  const all = madeUpFiles(8, 60, 24);
  // The step's own file list starts at 2012q1; the made-up filings start in 2012q2. 2013q1 is "not published".
  const zips = new Map<string, Buffer>();
  for (const [name, f] of all) if (name !== "2013q1") zips.set(name, await makeZip([{ name: "sub.txt", text: f.sub.join("\n") + "\n" }, { name: "num.txt", text: f.num.join("\r\n") + "\r\n" }]));
  const asked: string[] = [];
  let failNext = 0;
  let refuse = false;
  const serve = (async (u: string, init?: { headers?: Record<string, string> }) => {
    const name = /([0-9]{4}q[1-4])\.zip$/.exec(String(u))?.[1] ?? "";
    asked.push(name);
    assert.match(String(u), /^https:\/\/www\.sec\.gov\/files\/dera\/data\/financial-statement-data-sets\//);
    assert.match(init?.headers?.["User-Agent"] ?? "", /tester@example\.com/, "the declared contact is sent");
    if (refuse) return new Response("no", { status: 403 });
    if (failNext > 0) { failNext--; return new Response("busy", { status: 503 }); }
    const zip = zips.get(name);
    return zip ? new Response(new Uint8Array(zip), { status: 200, headers: { "content-length": String(zip.length) } }) : new Response("none", { status: 404 });
  }) as unknown as typeof fetch;
  // A clock the test moves, so "the newest quarter that has ended" is 2018q1 and the file list is short.
  let clock = Date.parse("2018-05-01T00:00:00Z");
  const deps = { fetch: serve, register: REGISTER, contact: true, fileScored: false, gapMs: 0, now: () => clock };
  const pass = (ms: number, maxFiles?: number) => runRevgrowthHistory(sql, { until: clock + ms, source: maxFiles ? "collector" : "jobs route", maxFiles, deps });

  assert.match((await pass(280_000)).note, /^revgrowth history off/);
  assert.equal(asked.length, 0, "off: nothing is asked of the SEC");
  await setRevgrowthMode(sql, true, clock);

  // Too little time left: nothing asked, and the note is a routine wait.
  assert.match((await pass(20_000, 1)).note, /waits for a pass with 45 s free \(0 of 25 files stored\)/);
  assert.equal(asked.length, 0);

  // One file a collector pass. 2012q1 has no made-up filings (404): listed as missing, and the pass goes on... next pass.
  const first = await pass(120_000, 1);
  assert.match(first.note, /2012q1 is not published \(404\); 0 of 25 files stored/);
  const second = await pass(120_000, 1);
  assert.match(second.note, /2012q2 stored \(\d+ filings, \d+ revenue facts/);
  assert.deepEqual(asked, ["2012q1", "2012q2"]);

  // A failed read is tried again and never called missing.
  failNext = 1;
  const failed = await pass(120_000, 1);
  assert.match(failed.note, /^revgrowth history partial: 2012q3 answered 503; 1 of 25 files stored/);
  let s = (await readHistoryState(sql))!;
  assert.deepEqual(s.missing, ["2012q1"]);
  assert.equal(s.failures["2012q3"].n, 1);

  // A refusal stops this step and every other SEC reader for a day (the shared record).
  refuse = true;
  assert.match((await pass(120_000, 1)).note, /^revgrowth history stopped: the SEC turned the request for 2012q3 down \(403\); no SEC read for a day/);
  const [refusal] = await sql<{ status: string }>`select value->>'status' as status from kv where key = 'sec-refusal'`;
  assert.equal(refusal.status, "403");
  refuse = false;
  const before = asked.length;
  assert.match((await pass(120_000, 1)).note, /^revgrowth history paused: the SEC turned a request down in the last day/);
  assert.equal(asked.length, before, "paused: nothing is asked");
  // audit33: after the pause the refused file is not first in line again; it waits three days and is not called missing.
  clock += 25 * 3600_000;
  assert.match((await pass(120_000, 1)).note, /2012q4 stored/);
  assert.deepEqual((await readHistoryState(sql))!.missing, ["2012q1"]);
  clock += 48 * 3600_000;

  // A call of its own reads the rest. 2013q1 answers 404 in the middle of the history: the run stops before scoring.
  const held = await pass(100_000_000);
  assert.equal(held.stage, "gather");
  assert.match(held.note, /^revgrowth history paused: the SEC answered 404 for 2 files that should exist \(2012q1, 2013q1\); not going on to scoring/);
  assert.match((await revgrowthProgress(sql))!.text, /answered "not found" for 2 that should exist \(2012q1, 2013q1\)\. The run has stopped before scoring/);
  assert.equal(await readHistoryResults(sql), null);
  // Asked again, they are still not there; accepted, the run goes on: the groups, then the scoring, in order.
  await setMissingRule(sql, "retry", clock);
  assert.match((await pass(100_000_000)).note, /paused: the SEC answered 404 for 2 files/);
  assert.equal(asked.filter((x) => x === "2013q1").length, 2);
  await setMissingRule(sql, "allow", clock);
  const rest = await pass(100_000_000);
  assert.equal(rest.stage, "scored", rest.note);
  assert.match(rest.note, /scored \d+ company-quarters from \d+ filers/);
  s = (await readHistoryState(sql))!;
  assert.deepEqual(s.missing, ["2012q1", "2013q1"]);
  assert.equal(Object.keys(s.done).length, 23);
  assert.equal(s.partsDone.length, PARTS);
  assert.equal(asked.filter((x) => x === "2014q1").length, 1, "one request per file");
  assert.equal(s.scoreAttempts, 1);

  // What it kept is what the script's fold gives on the same files (2013q1 missing from both).
  const published = new Map([...all].filter(([name]) => name !== "2013q1"));
  const a = await scriptFold(published);
  const want = scoreAndWrite({ rows: a.rows, files: [...published.keys()], missing: ["2012q1", "2013q1"], companies: a.companies, stopped: a.stopped }, s.scoredAt!, "on the deployed server");
  const kept = (await readHistoryResults(sql))!;
  assert.equal(kept.text, want.text);
  assert.equal(s.panel.rows, a.rows.length);
  assert.equal(s.panel.companies, a.companies);
  assert.ok((await storedRows(sql, 0))!.length > 20);

  // Scored once: another call changes nothing, whatever the clock says.
  clock += 3600_000;
  assert.match((await pass(100_000_000)).note, /done: scored once, not scored again/);
  assert.equal((await readHistoryResults(sql))!.scoredAt, kept.scoredAt);
  const progress = (await revgrowthProgress(sql))!;
  assert.equal(progress.stage, "scored");
  assert.match(progress.text, /^Scored on /);
  // The store is kept until the committed file says scored.
  assert.match(await purgeRevgrowthStore(sql, { fileScored: false }), /nothing removed/);
  assert.match(await purgeRevgrowthStore(sql, { fileScored: true }), /removed \d+ stored packs/);
  assert.equal((await sql`select count(*)::int as n from kv where key = ${RESULTS_KEY}`)[0].n, 1);
});

test("scoring waits for a pass of its own, refuses a changed register entry, and never runs when the file is scored", async () => {
  process.env.SEC_CONTACT = "Pulse Desk test tester@example.com";
  const sql = await memoryDb();
  const all = madeUpFiles(3, 20, 12);
  const zips = new Map<string, Buffer>();
  for (const [name, f] of all) zips.set(name, await makeZip([{ name: "sub.txt", text: f.sub.join("\n") }, { name: "num.txt", text: f.num.join("\n") }]));
  const serve = (async (u: string) => {
    const zip = zips.get(/([0-9]{4}q[1-4])\.zip$/.exec(String(u))?.[1] ?? "");
    return zip ? new Response(new Uint8Array(zip), { status: 200 }) : new Response("none", { status: 404 });
  }) as unknown as typeof fetch;
  let clock = Date.parse("2015-08-01T00:00:00Z");
  let register = REGISTER;
  const deps = () => ({ fetch: serve, register, contact: true, fileScored: false, gapMs: 0, now: () => clock });
  await setRevgrowthMode(sql, true, clock);
  await setMissingRule(sql, "allow", clock); // the made-up history has no 2012q1 file; that gap is accepted here
  // 150 s: enough to gather and work the groups out, not enough to start scoring.
  const ready = await runRevgrowthHistory(sql, { until: clock + 150_000, source: "jobs route", deps: deps() });
  assert.equal(ready.stage, "ready", ready.note);
  assert.match(ready.note, /ready to score; waits for a call of its own with 200 s free/);
  assert.equal(await readHistoryResults(sql), null);
  // The register changed since the first pass: refuse.
  register = async () => (await REGISTER()).map((e, i) => (i === 2 ? { ...e, claim: "edited" } : e));
  const refused = await runRevgrowthHistory(sql, { until: clock + 280_000, source: "jobs route", deps: deps() });
  assert.match(refused.note, /^revgrowth history failed: register entry 2026-12-08-revgrowth-c-next-quarter-range-history changed since the first pass/);
  assert.equal(await readHistoryResults(sql), null);
  // The committed file already says scored: nothing runs.
  const done = await runRevgrowthHistory(sql, { until: clock + 280_000, source: "jobs route", deps: { ...deps(), fileScored: true } });
  assert.match(done.note, /scored once, not scored again/);
  assert.equal(await readHistoryResults(sql), null);
  clock += 1;
});

// ------------------------------------------------------------------ the "sec figures" step: Under $10 cards first, and their evidence

import { collectSecFigures } from "./sec-figures.server.ts";
import { EVIDENCE_TRIED_KEY, passTiming, readTimeoutMs, secFigsOrder } from "./sec-figures.ts";

test("an Under $10 card with no evidence yet goes first, as soon as the reader will fetch its file again", () => {
  const now = Date.parse("2026-12-09T12:00:00Z");
  const day = 86_400_000;
  const readAt = new Map([["CHEAPOLD", { at: now - 2 * day, ok: true }], ["CHEAPNEW", { at: now - day / 2, ok: true }], ["HAS", { at: now - 2 * day, ok: true }], ["BIG", { at: now - 30 * day, ok: true }]]);
  const cards = { cheap: new Set(["CHEAPOLD", "CHEAPNEW", "HAS", "NEVER"]), settled: new Set(["HAS"]) };
  // NEVER (never read) and CHEAPOLD (read two days ago: the reader fetches again) are first; CHEAPNEW's copy is under a
  // day old, so a read would fetch nothing: it waits. HAS has its evidence and is not due for a week. BIG is ordinary.
  assert.deepEqual(secFigsOrder(["NEVER", "CHEAPOLD", "CHEAPNEW", "HAS", "LISTED"], ["BIG"], readAt, now, cards), ["NEVER", "CHEAPOLD", "LISTED", "BIG"]);
  // Without the cards the order is as it was.
  assert.deepEqual(secFigsOrder(["NEVER", "CHEAPOLD", "CHEAPNEW", "HAS", "LISTED"], ["BIG"], readAt, now), ["LISTED", "NEVER", "BIG"]);
  assert.equal(readTimeoutMs(60_000), 20_000);
  assert.equal(readTimeoutMs(6_000), 8_000);
  assert.equal(readTimeoutMs(-500), 5_000);
  assert.equal(passTiming(4_000, 1_250, 3), "had 4.0 s, slowest read 1.3 s");
  assert.equal(passTiming(20_000, 0, 0), "had 20 s");
});

test("the sec figures pass keeps a card's evidence from the file it fetched, and notes a card with none", async () => {
  const sql = await memoryDb();
  const now = Date.parse("2026-12-09T12:00:00Z");
  const q = (start: string, end: string, val: number, filed: string) => ({ start, end, val, form: "10-Q", filed, accn: "0001234567-26-000123", fy: 2026, fp: "Q3" });
  const bal = (end: string, val: number) => ({ end, val, form: "10-Q", filed: "2026-11-05", accn: "0001234567-26-000123" });
  const quarters: Array<[string, string]> = [["2025-07-01", "2025-09-30"], ["2025-10-01", "2025-12-31"], ["2026-01-01", "2026-03-31"], ["2026-04-01", "2026-06-30"], ["2026-07-01", "2026-09-30"]];
  const facts = { cik: 1234567, entityName: "Made Up Corp", facts: { "us-gaap": { Revenues: { units: { USD: quarters.map(([s, e], i) => q(s, e, [20e6, 22e6, 24e6, 26e6, 30e6][i], i === 4 ? "2026-11-05" : "2026-08-05")) } }, ContractWithCustomerLiabilityCurrent: { units: { USD: [bal("2025-09-30", 5e6), bal("2026-09-30", 9e6)] } } } } };
  const asked: Array<[string, number]> = [];
  const note = await collectSecFigures(sql, {
    now,
    deps: {
      contact: true, onLists: ["BOARD", "CARD", "FUND"], cheap: ["CARD", "FUND"], universe: ["BIG"], pauseMs: 0,
      read: async (s, _t, timeoutMs) => { asked.push([s, timeoutMs]); return s === "CARD" ? { paused: false, status: "ok", raw: facts } : s === "FUND" ? { paused: false, status: "none", raw: null } : { paused: false, status: "ok" }; },
    },
  });
  assert.deepEqual(asked.map((a) => a[0]), ["CARD", "FUND", "BOARD", "BIG"], "the cards first");
  assert.ok(asked.every((a) => a[1] >= 5_000 && a[1] <= 20_000));
  assert.match(note, /^sec figures read 3 with figures, 1 without; 0 due; evidence kept for 1 Under \$10 card, 0 still to read \(had 20 s, slowest read /);
  const [kept] = await sql<{ value: { period: string; items: Array<{ key: string; tone: string }>; notRead: string[] } }>`select value from kv where key = 'revgrowth-evidence:CARD'`;
  assert.equal(kept.value.period, "2026-09-30");
  assert.deepEqual(kept.value.items.map((i) => [i.key, i.tone]), [["deferred", "supports"]]);
  assert.deepEqual(kept.value.notRead, []);
  // FUND has no filings to read evidence from: noted, so it is not first again on the next pass.
  const [tried] = await sql<{ value: Record<string, number> }>`select value from kv where key = ${EVIDENCE_TRIED_KEY}`;
  assert.deepEqual(Object.keys(tried.value), ["FUND"]);
  const again: string[] = [];
  await collectSecFigures(sql, { now: now + 3600_000, deps: { contact: true, onLists: ["BOARD", "CARD", "FUND"], cheap: ["CARD", "FUND"], universe: [], pauseMs: 0, read: async (s) => { again.push(s); return { paused: false, status: "ok" }; } } });
  assert.deepEqual(again, ["BOARD", "CARD", "FUND"], "no kept copies in this made-up store, so all are due; the cards are no longer ahead of the board");
});
