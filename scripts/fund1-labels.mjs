// fund1 (2026-12-30-fund1-what-funds-hold, "kinds"): the managers to be labelled, by lot and blind, and the judging of the rule
// that sorts them. The managers come from /api/jobs?fund=managers and stay in a folder outside the repository; what may be
// committed is the SEC number with its label. No network.
//   node --experimental-strip-types scripts/fund1-labels.mjs pool  <parts dir> <pool.json>        the lot of the quarter; never written over
//   node --experimental-strip-types scripts/fund1-labels.mjs sheet <parts dir> <pool.json> learn|aside|twice <sheet.txt>
//        name, state, what the report looks like, the ten largest stocks. Not the rule's answer.
//   node --experimental-strip-types scripts/fund1-labels.mjs seal  <pool.json> learn|aside|twice <labels.json>   the SHA-256 to commit first
//   node --experimental-strip-types scripts/fund1-labels.mjs judge <parts dir> <pool.json> <aside.json> <twice.json> <sha256 of aside.json> <out.json>
// A labels file: { "about": "...", "read": { "<SEC number>": ["<kind>", "name" | "holdings" | "known firm"], ... } }
import { createHash } from "node:crypto";
import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { gunzipSync } from "node:zlib";
import { BARS, KINDS, KIND_VERSION, RESTS_ON, judgeKinds, kindOf, sameTwice } from "../src/lib/funds/kinds.ts";

export const SEED = "fund1 managers 2026-12-30";
const sha = (s) => createHash("sha256").update(s).digest("hex"), LEAST = BARS.learn + BARS.aside;
export function managersOf(dir) {
  const by = new Map(), quarters = new Set();
  for (const f of readdirSync(dir).filter((x) => /\.json\.gz$/.test(x))) { const p = JSON.parse(gunzipSync(readFileSync(`${dir}/${f}`)).toString("utf8")); quarters.add(p.quarter); for (const m of p.managers) by.set(m.cik, m); }
  if (quarters.size !== 1) throw new Error("the parts are of more than one quarter, or none");
  return by;
}
export const lotOf = (numbers) => [...numbers].map((c) => [sha(`${SEED}|${c}`), c]).sort((x, y) => (x[0] < y[0] ? -1 : 1)).map(([, c]) => c);
export function partOf(lot, which) {
  const aside = lot.slice(BARS.learn, LEAST);
  if (which === "learn") return lot.slice(0, BARS.learn);
  if (which === "aside") return aside;
  if (which === "twice") return aside.slice(0, BARS.twice); // the lot has already mixed them
  throw new Error("learn, aside or twice");
}
export function readLabels(json, numbers) {
  const read = json.read ?? {}, missing = numbers.filter((c) => !read[c]), more = Object.keys(read).filter((c) => !numbers.includes(c));
  if (missing.length || more.length) throw new Error(`${missing.length} managers without a label, ${more.length} labels of managers not on the sheet`);
  return numbers.map((cik) => { const [kind, on] = read[cik]; if (!KINDS.includes(kind) || !RESTS_ON.includes(on)) throw new Error(`${cik}: not a label of the sheet`); return { cik, kind, on }; });
}
const pc = (x) => (x == null ? "not known" : `${Math.round(x * 100)}%`);
export const featuresOf = (m) => ({ name: m.name, stocks: m.stocks, top10: m.top10, options: m.options, funds: m.funds, turnover: m.turnover, money: m.value, others: m.others });
export const card = (m) => `${m.cik}  ${m.name}  (${m.state || "?"})\n  ${m.stocks} stocks; ten largest ${pc(m.top10)}; puts and calls ${pc(m.options)}; exchange-traded funds ${pc(m.funds)}; turned over ${pc(m.turnover)}; ${m.value == null ? "worth not known" : `$${(m.value / 1e6).toFixed(0)} million`}; reports for ${m.others} others\n  ${m.largest.join("; ")}\n`;
function main([what, ...a]) {
  const json = (f) => JSON.parse(readFileSync(f, "utf8"));
  if (what === "pool") {
    if (existsSync(a[1])) throw new Error("the pool is fixed already");
    const by = managersOf(a[0]);
    if (by.size < LEAST) throw new Error(`${by.size} managers; ${LEAST} are needed`);
    writeFileSync(a[1], `${JSON.stringify({ seed: SEED, managers: by.size, lot: lotOf(by.keys()) })}\n`);
    console.log(`${by.size} managers in the pool, sha256 ${sha(readFileSync(a[1]))}`);
  } else if (what === "sheet") {
    const by = managersOf(a[0]), mine = partOf(json(a[1]).lot, a[2]);
    writeFileSync(a[3], `Kinds: ${KINDS.join(", ")}. What it rests on: ${RESTS_ON.join(", ")}.\n\n${mine.map((c) => card(by.get(c))).join("\n")}`);
    console.log(`${mine.length} managers on the sheet`);
  } else if (what === "seal") {
    const l = readLabels(json(a[2]), partOf(json(a[0]).lot, a[1])), n = {};
    for (const x of l) n[x.kind] = (n[x.kind] ?? 0) + 1;
    console.log(JSON.stringify({ managers: l.length, kinds: n, sha256: sha(readFileSync(a[2])) }));
  } else if (what === "judge") {
    if (KIND_VERSION === 0) throw new Error("version 0 is the draft written before a manager was read; it is not judged");
    const by = managersOf(a[0]), lot = json(a[1]).lot, raw = readFileSync(a[2]);
    if (sha(raw) !== a[4]) throw new Error("the labels are not the ones that were sealed");
    const aside = readLabels(JSON.parse(raw), partOf(lot, "aside")), twice = sameTwice(aside, readLabels(json(a[3]), partOf(lot, "twice"))), said = new Map(aside.map((l) => [l.cik, kindOf(featuresOf(by.get(l.cik)))]));
    const out = { registerId: "2026-12-30-fund1-what-funds-hold", rule: KIND_VERSION, reader: "an AI reader", labelsSha256: a[4], twice, ...(twice.clear ? judgeKinds(aside, said) : { void: "the two readings do not agree enough" }) };
    writeFileSync(a[5], `${JSON.stringify(out, null, 1)}\n`);
    console.log(JSON.stringify({ twice, passed: out.kinds?.filter((k) => k.verdict === "passed").map((k) => k.kind) }));
  } else throw new Error("pool, sheet, seal or judge");
}
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) main(process.argv.slice(2));
