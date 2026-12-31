// earn7: one command each for the two counts that wait for papers to be read (research/earn/round7.md, "What waits").
//   node --experimental-strip-types scripts/earn7-ready.mjs figures <fresh dir> <dir with the fh-* and fl-* exports> <as of day>
//        fetches ?trends=part, lays the two programs side by side on 200 companies by lot, and only if they agree in full counts the
//        four figures no older store held; then writes a sheet of 20 reports to check by hand against the filed papers.
//   node --experimental-strip-types scripts/earn7-ready.mjs words <fresh dir>
//        fetches ?words=part, draws the lot of the earn6 entry and writes the two sheets for the readers.
// SITE is the site's address and SECRET_FILE the file with the cron key; the key goes into a header and is never printed.
// Asks the site only, at minutes 00-09 and 30-39; `--offline` uses what the folder holds. No SEC request and no price.
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, readdirSync, symlinkSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";
import { companies, count, differences, readOne } from "./earn6-count.mjs";
import { NOT_HELD_YET, readingAt } from "../src/lib/trends/readings.ts";
import * as R from "../src/lib/trends/rule.ts";

const here = fileURLToPath(new URL(".", import.meta.url));
/** Fewer companies than this and the count waits: 200 are needed for the check alone. */
export const LEAST_COMPANIES = 1000;
export const inWindow = (t = Date.now()) => t % 1_800_000 < 9.2 * 60_000;

/** Every page of ?trends=part or ?words=part, each handed to `keep`. Stops at the first answer that is not a full page. */
export async function pages(what, keep, get = fetch, may = inWindow) {
  const site = process.env.SITE, key = readFileSync(process.env.SECRET_FILE ?? "", "utf8").trim(); let after = "", n = 0;
  for (;;) {
    if (!may()) throw new Error("outside the reading minutes (00-09 and 30-39): run it again then, into a fresh folder");
    const r = await get(`${site}/api/jobs?${what}=part${after ? `&after=${encodeURIComponent(after)}` : ""}`, { headers: { authorization: `Bearer ${key}` }, signal: AbortSignal.timeout(60_000) });
    if (!r.ok) throw new Error(`the site answered ${r.status}`);
    const page = await r.json(); if (page.ok === false) throw new Error(`the site said no: ${String(page.error ?? page.note).slice(0, 200)}`);
    keep(page, n++); if (!page.next) return n;
    if (page.next === after) throw new Error("the site gave the same page twice"); after = page.next;
  }
}
/** Twenty reports by lot, each with the figures behind one reading, for a reader who opens the filed paper. */
export function handSheet(cos, n = 20) {
  const all = []; for (const [cik, c] of cos) for (const q of c.quarters) for (const k of NOT_HELD_YET) if (readingAt(k, c.quarters, q) && R.openYear(readingAt(k, c.quarters, q).day)) all.push([k, cik, c.symbol, q]);
  const lot = R.shuffled(all.sort((a, b) => (a[1] + a[3].end + a[0] < b[1] + b[3].end + b[0] ? -1 : 1)), R.dice(R.TURN.seed)), used = new Set(), out = [];
  for (const k of NOT_HELD_YET) for (const x of lot) { if (out.filter((o) => o.reading === k).length >= n / NOT_HELD_YET.length) break; if (x[0] !== k || used.has(x[1])) continue; used.add(x[1]); const q = x[3], f = (v) => (v ? { value: v[0], filed: v[1] } : null); out.push({ reading: k, cik: x[1], symbol: x[2], periodEnd: q.end, inventory: f(q.inventory), receivables: f(q.receivables), debtDueWithinAYear: f(q.dueSoon), cashAndShortInvestments: f(q.cashHeld), plantSpending12Months: f(q.capex), sales12Months: Object.fromEntries(Object.entries(q.sales ?? {}).map(([t, v]) => [t, f(v)])), inThePaper: null }); }
  return out;
}
export function figures(dir, asOf, industryOf, least = LEAST_COMPANIES) {
  const cos = companies(dir), held = [...cos].filter(([, c]) => c.quarters.some((q) => q.inventory || q.receivables || q.dueSoon || q.capex)).map(([k]) => k).sort();
  if (held.length < least) throw new Error(`${held.length} companies with kept figures; the count waits for ${least}`);
  const lot = R.shuffled(held, R.dice(R.TURN.seed)).slice(0, 200), list = join(dir, "ciks.txt"), second = join(dir, "second.json"); writeFileSync(list, `${lot.join("\n")}\n`);
  execFileSync("python3", ["-I", join(here, "earn6-second.py"), dir, second, list]);
  const d = differences(Object.fromEntries(lot.map((k) => [k, readOne(cos.get(k))])), JSON.parse(readFileSync(second, "utf8")));
  const check = { companies: d.companies, readings: d.readings, turns: d.turns, differences: d.differences.length };
  if (check.differences) { writeFileSync(join(dir, "differences.json"), JSON.stringify(d.differences, null, 1)); throw new Error(`the two programs differ ${check.differences} times: nothing was counted (differences.json)`); }
  const { out } = count(cos, asOf, industryOf, NOT_HELD_YET), lasts = Object.fromEntries(NOT_HELD_YET.map((k) => [k, out[k].real.judged > 0 && out[k].real.backIn100 < out[k].chance.backIn100]));
  writeFileSync(join(dir, "count.json"), JSON.stringify({ registerId: "2026-12-30-earn6-company-trends", asOf, companies: held.length, check, readings: out, lastsBetterThanChance: lasts }, null, 1)); writeFileSync(join(dir, "by-hand.json"), JSON.stringify(handSheet(cos), null, 1));
  return { check, lasts };
}
async function main([what, dir, ...a]) {
  const offline = a.includes("--offline"); if (!["figures", "words"].includes(what) || !dir) throw new Error("figures <fresh dir> <exports dir> <as of day> | words <fresh dir>");
  mkdirSync(dir, { recursive: true }); if (!offline && readdirSync(dir).length) throw new Error("the folder is not empty: a half-fetched one is never added to");
  if (what === "figures") {
    if (!offline) { const n = await pages("trends", (p, i) => writeFileSync(join(dir, `ft-${String(i).padStart(4, "0")}.jsonl.gz`), gzipSync(p.companies.map((c) => JSON.stringify(c)).join("\n") + "\n"))); console.log(n, "pages"); for (const f of readdirSync(a[0]).filter((x) => /^f[hl]-.*\.jsonl\.gz$/.test(x))) symlinkSync(resolve(a[0], f), join(dir, f)); }
    const { industries } = await import("./rise5-waves.mjs"), ind = industries();
    console.log(JSON.stringify(figures(dir, a[1], (s) => ind.get(String(s).toUpperCase().replace(/[-/]/g, ".")) ?? null)));
  } else {
    const parts = join(dir, "parts"), run = (...x) => process.stdout.write(execFileSync(process.execPath, ["--experimental-strip-types", join(here, "earn6-corpus.mjs"), ...x]));
    if (!offline) { mkdirSync(parts); console.log(await pages("words", (p, i) => writeFileSync(join(parts, `${String(i).padStart(4, "0")}.json`), JSON.stringify(p))), "pages"); }
    if (!existsSync(join(dir, "lot.json"))) run("lot", parts, join(dir, "lot.json"));
    for (const h of ["work", "aside"]) run("sheet", parts, join(dir, "lot.json"), h, join(dir, `${h}.txt`));
  }
}
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) await main(process.argv.slice(2));
