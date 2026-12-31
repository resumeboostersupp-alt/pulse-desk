// earn9: how many companies are read by industry and quarter, the count of waves, the same by lot, and the readers' draw (register
// 2026-12-31-earn9-trends-across-companies). Reads the site's own exports saved OUTSIDE the repository; no request, no price.
//   N="node --experimental-strip-types scripts/earn9-waves.mjs"
//   $N read  <exports dir> <dir>        readings.json: each company's readings (industry by number), for the count and the second program
//   $N held  <dir>                      how many companies can be read, by industry, kind and quarter; no trend
//   $N count <dir> <day>                cells.json: every cell looked at, once
//   $N lots  <dir> <day> <from> <to>    industries dealt out by lot, deals from..to
//   $N season <dir> <day>               the lines read again 45 and 150 days after the quarter's end
//   $N draw  <dir>                      items.txt for the readers and key.json, which they never see
//   $N seal  <dir>                      fingerprints of the count, the draw, the labels and the code
//   $N judge <dir>                      lays the answers beside the rule, once; needs research/earn/round9-seals.json
import { createHash } from "node:crypto";
import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { gunzipSync } from "node:zlib";
import { companies, industries } from "./earn8-numbers.mjs";
import { quarterBefore } from "../src/lib/trends/across.ts";
import { SHOWN } from "../src/lib/trends/numbers-page.ts";
import { dice, shuffled } from "../src/lib/trends/rule.ts";
import { WAVE, cellsAt, daysFor, readingsOf, yearBefore } from "../src/lib/trends/waves.ts";

export const ENTRY = "2026-12-31-earn9-trends-across-companies", SEED = 20261233;
const plain = (s) => String(s ?? "").trim().toUpperCase().replace(/[-/]/g, "."), here = fileURLToPath(new URL("..", import.meta.url)), sha = (x) => createHash("sha256").update(x).digest("hex");
export function load(dir) {
  const ind = industries(), symbol = new Map();
  for (const f of readdirSync(dir).filter((f) => /^fh-.*\.jsonl\.gz$/.test(f)).sort()) for (const l of gunzipSync(readFileSync(join(dir, f))).toString("utf8").split("\n")) if (l) { const o = JSON.parse(l); symbol.set(String(o.cik), plain(o.symbol)); }
  return [...companies(dir, (s) => ind.get(s) ?? null)].sort((a, b) => (a[0] < b[0] ? -1 : 1)).map(([id, qs]) => ({ id, industry: ind.get(symbol.get(id)), readings: readingsOf(qs) }));
}
export const pack = (cos) => cos.map((c) => ({ id: c.id, industry: c.industry, r: [...c.readings.values()].map((r) => [r.quarter, r.end, Object.entries(r.kinds).map(([k, v]) => [SHOWN.indexOf(k), v.day, v.shows ? 1 : 0])]) }));
export const unpack = (rows) => rows.map((c) => ({ id: c.id, industry: c.industry, readings: new Map(c.r.map(([quarter, end, kinds]) => [quarter, { quarter, end, kinds: Object.fromEntries(kinds.map(([k, day, s]) => [SHOWN[k], { day, shows: s === 1 }])) }])) }));
export const quartersIn = (cos, today) => [...new Set(cos.flatMap((c) => [...c.readings.keys()]))].filter((q) => daysFor(q, today)).sort();
export function byLot(cos, today, from, to, seed = SEED) {
  const rand = dice(seed), names = cos.map((c) => c.industry), quarters = quartersIn(cos, today), out = [];
  for (let k = 0; k < to; k++) { const deal = shuffled(names, rand); if (k < from) continue; let looked = 0, sizes = 0, lines = 0, withLine = 0, quartersLooked = 0; for (const q of quarters) { const cells = cellsAt(cos, q, today, undefined, deal), n = cells.filter((c) => c.line).length; if (cells.length) quartersLooked++; looked += cells.length; sizes += cells.filter((c) => c.size).length; lines += n; if (n) withLine++; } out.push({ deal: k, looked, sizes, lines, withLine, quarters: quartersLooked }); }
  return out;
}
/** Lines of one industry and kind in quarters that follow each other are one run. */
export function runsOf(lines) {
  const by = new Map(); for (const c of [...lines].sort((a, b) => (a.quarter < b.quarter ? -1 : 1))) { const k = `${c.kind}|${c.industry}`, runs = by.get(k) ?? []; by.set(k, runs); const r = runs.at(-1); if (r && r.at(-1).quarter === quarterBefore(c.quarter)) r.push(c); else runs.push([c]); }
  return [...by.keys()].sort().flatMap((k) => by.get(k));
}
export function drawItems(cells, seed = SEED + 1, most = 20) {
  const rand = dice(seed), lines = shuffled(runsOf(cells.filter((c) => c.line)).map((r) => shuffled(r, rand)[0]), rand).slice(0, most), rest = cells.filter((c) => !c.line);
  const near = shuffled(rest.filter((c) => c.size), rand).slice(0, Math.ceil(lines.length / 2)), other = shuffled(rest.filter((c) => !c.size && c.shows >= 3), rand).slice(0, lines.length - near.length);
  return shuffled([...lines, ...near, ...other], rand).map((c, i) => ({ id: `G${String(i + 1).padStart(2, "0")}`, ...c }));
}
export const itemText = (c) => { const row = (n, s) => `  ${n}: now ${s.shows} of ${s.read} show it; a year ago ${s.showsThen} of ${s.readThen}. Of the ${s.both} looked at both times, ${s.came} started and ${s.went} stopped.`; return `${c.id}\n${row("the group", c)}\n${row("all others", c.others)}`; };
export const CODE = ["src/lib/trends/waves.ts", "scripts/earn9-waves.mjs"];
export function settle(files) {
  const by = {}; for (const [who, text] of files) for (const l of text.split("\n")) { const m = /^(G\d+)\s+(yes|no)$/i.exec(l.trim()); if (m) (by[m[1]] ??= {})[who] = m[2].toLowerCase(); else if (l.trim()) throw new Error(`a line that is no answer: ${l}`); }
  return Object.fromEntries(Object.entries(by).map(([id, r]) => [id, r.a && r.a === r.b ? r.a : r.a && r.b && r.c ? r.c : null]));
}
export function score(items, truth) {
  const o = { items: items.length, taken: 0, right: 0, there: 0, found: 0 };
  for (const c of items) { const a = truth[c.id]; if (!a) throw new Error(`${c.id} is not settled`); if (c.line) o.taken++; if (a === "yes") o.there++; if (c.line && a === "yes") { o.right++; o.found++; } }
  return { ...o, answer: o.taken < 12 || o.there < 12 ? "too few to tell" : o.right / o.taken >= 0.9 && o.found / o.there >= 0.7 ? "passed" : "did not pass" };
}
const labels = (dir) => (existsSync(join(dir, "labels")) ? readdirSync(join(dir, "labels")).filter((f) => /^[abc]\.txt$/.test(f)).sort() : []);

async function main([what, ...a]) {
  const read = (f) => JSON.parse(readFileSync(f, "utf8")), cos = (d) => unpack(read(join(d, "readings.json")));
  if (what === "read") { const c = load(a[0]); writeFileSync(join(a[1], "readings.json"), JSON.stringify(pack(c))); console.log(c.length, "companies"); }
  else if (what === "held") {
    const out = {}; for (const c of cos(a[0])) for (const [q, r] of c.readings) for (const k of Object.keys(r.kinds)) { const o = ((out[k] ??= {})[q] ??= {}); o[c.industry] = (o[c.industry] ?? 0) + 1; }
    writeFileSync(join(a[0], "held.json"), JSON.stringify(out)); for (const k of SHOWN) console.log(k, Object.keys(out[k]).sort().slice(-5).map((q) => `${q} ${Object.values(out[k][q]).filter((n) => n >= WAVE.least).length} industries of ${WAVE.least} or more, ${Object.values(out[k][yearBefore(q)] ?? {}).filter((n) => n >= WAVE.least).length} a year before`).join("; "));
  } else if (what === "count") {
    const f = join(a[0], "cells.json"); if (existsSync(f)) throw new Error("counted already: it runs once");
    const c = cos(a[0]), cells = quartersIn(c, a[1]).flatMap((q) => cellsAt(c, q, a[1])); writeFileSync(f, JSON.stringify({ registerId: ENTRY, today: a[1], cells }));
    const lines = cells.filter((x) => x.line); console.log(cells.length, "cells in", new Set(cells.map((x) => x.quarter)).size, "quarters;", cells.filter((x) => x.size).length, "meet the sizes;", lines.length, "lines in", new Set(lines.map((x) => x.quarter)).size, "quarters,", runsOf(lines).length, "runs");
    for (const x of lines) console.log(x.quarter, x.kind, x.industry, `${x.shows}/${x.read} was ${x.showsThen}/${x.readThen}; others ${x.others.shows}/${x.others.read} was ${x.others.showsThen}/${x.others.readThen}; P ${x.p.toExponential(1)}`);
  } else if (what === "lots") { const r = byLot(cos(a[0]), a[1], Number(a[2]), Number(a[3])); writeFileSync(join(a[0], `lots-${a[2]}.json`), JSON.stringify(r)); console.log(r.length, "deals", r.reduce((s, x) => s + x.lines, 0), "lines"); }
  else if (what === "season") {
    const c = cos(a[0]), lines = read(join(a[0], "cells.json")).cells.filter((x) => x.line), again = (lag) => lines.filter((l) => cellsAt(c, l.quarter, a[1], lag).some((x) => x.line && x.kind === l.kind && x.industry === l.industry)).length;
    console.log(JSON.stringify({ lines: lines.length, at45: again(45), at150: again(150), closedAt150: lines.filter((l) => !daysFor(l.quarter, a[1], 150)).length }));
  } else if (what === "draw") {
    if (existsSync(join(a[0], "key.json"))) throw new Error("drawn already"); const items = drawItems(read(join(a[0], "cells.json")).cells);
    writeFileSync(join(a[0], "key.json"), JSON.stringify(items, null, 1)); writeFileSync(join(a[0], "items.txt"), `${items.map(itemText).join("\n\n")}\n`); console.log(items.length, "items");
  } else if (what === "seal") console.log(JSON.stringify({ registerId: ENTRY, sealed: new Date().toISOString(), ...Object.fromEntries(["readings.json", "cells.json", "key.json", "items.txt"].map((f) => [f, sha(readFileSync(join(a[0], f)))])), labels: Object.fromEntries(labels(a[0]).map((f) => [f, sha(readFileSync(join(a[0], "labels", f)))])), code: Object.fromEntries(CODE.map((f) => [f, sha(readFileSync(join(here, f)))])) }, null, 1));
  else if (what === "judge") {
    const seal = read(join(here, "research/earn/round9-seals.json")), out = join(a[0], "judged.json"); if (existsSync(out)) throw new Error("judged already: it runs once");
    if (["readings.json", "cells.json", "key.json", "items.txt"].some((f) => seal[f] !== sha(readFileSync(join(a[0], f)))) || Object.entries(seal.labels).some(([f, h]) => sha(readFileSync(join(a[0], "labels", f))) !== h) || CODE.some((f) => seal.code[f] !== sha(readFileSync(join(here, f))))) throw new Error("something changed after the seal: nothing is judged");
    const items = read(join(a[0], "key.json")), truth = settle(labels(a[0]).map((f) => [f[0], readFileSync(join(a[0], "labels", f), "utf8")])), r = { registerId: ENTRY, ...score(items, truth) };
    writeFileSync(out, JSON.stringify(r)); console.log(JSON.stringify(r)); for (const c of items) if (c.line !== (truth[c.id] === "yes")) console.log(c.id, c.line ? "a line, readers say no" : `no line (${c.size ? "sizes met" : "sizes not met"}), readers say yes`, c.quarter, c.kind, c.industry, c.p.toExponential(1));
  } else throw new Error("read | held | count | lots | season | draw | seal | judge");
}
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) await main(process.argv.slice(2));
