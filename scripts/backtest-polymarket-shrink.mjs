// Does moving a Polymarket price toward 50 by a fixed, pre-set amount predict
// the outcome better than the price, on bets the amount was not learned from?
//
//   npm run backtest:shrink
//
// Registered in research/register.json (2026-12-01-polymarket-shrink). The two
// numbers of the correction are frozen in research/polymarket-shrink.json and
// were fitted on the first sample only. This reads the 60 days before that
// sample's window. Writes src/lib/shrink-results.ts.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { clusteredBand } from "./cluster-band-lib.mjs";

const here = (p) => fileURLToPath(new URL(p, import.meta.url));
// With "cheap" as its argument this scores the third sample for the cheap-yes claim; with none, the frozen shrink correction.
const CHEAP = process.argv[2] === "cheap";
const register = JSON.parse(readFileSync(here("../research/register.json"), "utf8")).entries.find((e) => e.id === (CHEAP ? "2026-12-01-polymarket-cheap-yes" : "2026-12-01-polymarket-shrink"));
if (!register) throw new Error("The registered test is missing from research/register.json.");
const frozen = JSON.parse(readFileSync(here("../research/polymarket-shrink.json"), "utf8"));
const first = new Set(JSON.parse(readFileSync(here("../data/cache/calibration.json"), "utf8")).polymarket.cases.map((c) => c.id));

const GAMMA = "https://gamma-api.polymarket.com";
const CLOB = "https://clob.polymarket.com";
const DAY = 86400;
const ANCHOR = Date.UTC(2026, 11, 1) / 1000;
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
async function get(url) {
  const res = await fetch(url, { headers: { Accept: "application/json", "User-Agent": "PulseDesk/1.0" }, signal: AbortSignal.timeout(25000) }).catch(() => null);
  if (!res) return null;
  if (res.status === 429 || res.status === 403) throw new Error("Polymarket refused a request. Stopped; nothing was saved.");
  return res.ok ? res.json() : null;
}
const iso = (t) => new Date(t * 1000).toISOString().replace(".000", "");
const cacheFile = here(CHEAP ? "../data/cache/polymarket-cheap.json" : "../data/cache/polymarket-shrink.json");
if (CHEAP && existsSync(here("../data/cache/polymarket-shrink.json"))) for (const c of JSON.parse(readFileSync(here("../data/cache/polymarket-shrink.json"), "utf8")).cases) first.add(c.id);
const [BACK_FROM, BACK_TO] = CHEAP ? [106, 165] : [46, 105];
let cache = existsSync(cacheFile) ? JSON.parse(readFileSync(cacheFile, "utf8")) : null;
if (!cache) {
  const picked = [];
  let looked = 0;
  let notScheduled = 0;
  for (let back = BACK_FROM; back <= BACK_TO; back++) {
    const from = ANCHOR - back * DAY;
    const data = await get(`${GAMMA}/markets?closed=true&limit=200&order=volumeNum&ascending=false&volume_num_min=10000&end_date_min=${iso(from)}&end_date_max=${iso(from + DAY)}`);
    await sleep(350);
    if (!Array.isArray(data)) continue;
    const perQuestion = new Map();
    let taken = 0;
    for (const m of data) {
      if (taken >= 60) break;
      let outcomes, prices, tokens;
      try {
        outcomes = JSON.parse(m.outcomes ?? "[]");
        prices = JSON.parse(m.outcomePrices ?? "[]");
        tokens = JSON.parse(m.clobTokenIds ?? "[]");
      } catch {
        continue;
      }
      if (outcomes.length !== 2 || String(outcomes[0]).toLowerCase() !== "yes" || !tokens[0] || !m.closedTime || first.has(String(m.id))) continue;
      const won = Number(prices[0]);
      if (!(won >= 0.99 || won <= 0.01)) continue;
      const close = Math.floor(Date.parse(String(m.closedTime).replace(" ", "T").replace(/\+00$/, "Z")) / 1000);
      const start = Math.floor(Date.parse(m.startDate ?? m.createdAt ?? "") / 1000);
      const end = Math.floor(Date.parse(m.endDate ?? "") / 1000);
      if (!Number.isFinite(close) || !Number.isFinite(start) || !Number.isFinite(end) || close - start < 2 * DAY) continue;
      looked += 1;
      if (Math.abs(close - end) > 6 * 3600) {
        notScheduled += 1;
        continue;
      }
      const event = String(m.events?.[0]?.id ?? m.id);
      if ((perQuestion.get(event) ?? 0) >= 5) continue;
      perQuestion.set(event, (perQuestion.get(event) ?? 0) + 1);
      picked.push({ id: String(m.id), token: tokens[0], close, yes: won >= 0.99, event });
      taken += 1;
    }
    if (back % 10 === 0) process.stdout.write("·");
  }
  const cases = [];
  let noPrice = 0;
  for (const m of picked) {
    const data = await get(`${CLOB}/prices-history?market=${m.token}&startTs=${m.close - 3 * DAY}&endTs=${m.close - DAY}&fidelity=60`);
    await sleep(330);
    const p = Number((data?.history ?? []).filter((h) => h.t <= m.close - DAY).at(-1)?.p);
    if (!(p > 0 && p < 1)) {
      noPrice += 1;
      continue;
    }
    cases.push({ id: m.id, event: m.event, close: m.close, yes: m.yes, p });
    if (cases.length % 200 === 0) process.stdout.write(".");
  }
  cache = { looked, notScheduled, picked: picked.length, noPrice, cases };
  writeFileSync(cacheFile, JSON.stringify(cache));
  console.log("");
}

if (CHEAP) {
  const scored = cache.cases.filter((c) => c.p >= 0.02 && c.p <= 0.2).sort((a, b) => a.close - b.close);
  const stat = (rows) => {
    const sums = new Map();
    const counts = new Map();
    for (const r of rows) {
      sums.set(r.event, (sums.get(r.event) ?? 0) + (r.yes ? 1 : 0) - r.p);
      counts.set(r.event, (counts.get(r.event) ?? 0) + 1);
    }
    const n = rows.length;
    const said = n ? rows.reduce((a, r) => a + r.p, 0) / n : 0;
    const came = n ? rows.filter((r) => r.yes).length / n : 0;
    if (sums.size < 3) return { bets: n, questions: sums.size, said, came, mean: 0, se: 0, t: 0 };
    const mean = [...sums.values()].reduce((a, b) => a + b, 0) / n;
    let v = 0;
    for (const [event, sum] of sums) v += (sum - mean * counts.get(event)) ** 2;
    const se = Math.sqrt((v * sums.size) / (sums.size - 1)) / n;
    return { bets: n, questions: sums.size, said, came, mean, se, t: se > 0 ? mean / se : 0 };
  };
  const half = Math.floor(scored.length / 2);
  const a = stat(scored.slice(0, half));
  const b = stat(scored.slice(half));
  const enoughCheap = a.questions >= 40 && b.questions >= 40;
  const dayOf = (t) => new Date(t * 1000).toISOString().slice(0, 10);
  const result = { generatedAt: new Date().toISOString(), registerId: register.id, registered: register.registered, looked: cache.cases.length, scored: scored.length, from: scored.length ? dayOf(scored[0].close) : null, to: scored.length ? dayOf(scored.at(-1).close) : null, first: a, second: b, whole: stat(scored), low: stat(scored.filter((c) => c.p < 0.1)), high: stat(scored.filter((c) => c.p >= 0.1)), enough: enoughCheap, pass: enoughCheap && a.t >= 2 && b.t >= 2 };
  writeFileSync(here("../src/lib/cheap-yes-results.ts"), `// Generated by \`npm run backtest:cheapyes\` (scripts/backtest-polymarket-shrink.mjs cheap). Do not edit by hand.
type Stat = { bets: number; questions: number; said: number; came: number; mean: number; se: number; t: number };

export const cheapYes: { generatedAt: string; registerId: string; registered: string; looked: number; scored: number; from: string | null; to: string | null; first: Stat; second: Stat; whole: Stat; low: Stat; high: Stat; enough: boolean; pass: boolean } = ${JSON.stringify(result)};\n`);
  const show = (s) => `said ${(100 * s.said).toFixed(1)}%, came true ${(100 * s.came).toFixed(1)}% (t ${s.t.toFixed(1)}, ${s.bets} bets in ${s.questions} questions)`;
  console.log(`${result.looked} scheduled-close bets, ${result.scored} priced 2 to 20 (${result.from} to ${result.to}).`);
  console.log(`1st half: ${show(a)}\n2nd half: ${show(b)}\nwhole: ${show(result.whole)}\n2 to 10: ${show(result.low)}\n10 to 20: ${show(result.high)}\n-> ${result.pass ? "PASS" : enoughCheap ? "no pass" : "too few"}`);
  process.exit(0);
}

const clamp = (x) => Math.min(0.99, Math.max(0.01, x));
const logit = (p) => Math.log(clamp(p) / (1 - clamp(p)));
const corrected = (p) => 1 / (1 + Math.exp(-(frozen.intercept + frozen.slope * logit(p))));
const loss = (q, yes) => -Math.log(yes ? clamp(q) : 1 - clamp(q));
function blocked(rows) {
  const sums = new Map();
  const counts = new Map();
  for (const r of rows) {
    sums.set(r.event, (sums.get(r.event) ?? 0) + loss(corrected(r.p), r.yes) - loss(r.p, r.yes));
    counts.set(r.event, (counts.get(r.event) ?? 0) + 1);
  }
  const n = rows.length;
  if (sums.size < 3) return { bets: n, questions: sums.size, mean: 0, se: 0, t: 0 };
  const mean = [...sums.values()].reduce((a, b) => a + b, 0) / n;
  let v = 0;
  for (const [event, sum] of sums) v += (sum - mean * counts.get(event)) ** 2;
  const se = Math.sqrt((v * sums.size) / (sums.size - 1)) / n;
  return { bets: n, questions: sums.size, mean, se, t: se > 0 ? mean / se : 0 };
}
const rows = [...cache.cases].sort((a, b) => a.close - b.close);
const mid = Math.floor(rows.length / 2);
const day = (t) => new Date(t * 1000).toISOString().slice(0, 10);
const firstHalf = blocked(rows.slice(0, mid));
const secondHalf = blocked(rows.slice(mid));
const whole = blocked(rows);
const enough = firstHalf.questions >= 60 && secondHalf.questions >= 60;
const pass = enough && firstHalf.t <= -2 && secondHalf.t <= -2;
// Math fix 2026-12-07: up to 5 bets share one question, so each band's z is counted by question (design effect,
// cluster-band-lib.mjs); zIid is the old figure treating every bet as independent.
const bands = Array.from({ length: 10 }, (_, k) => {
  const inBand = rows.filter((r) => Math.min(9, Math.floor(r.p * 10)) === k);
  const c = clusteredBand(inBand.map((r) => ({ cluster: r.event, yes: r.yes, p: r.p })));
  return { from: k / 10, to: (k + 1) / 10, n: c.n, said: c.said, came: c.came, z: c.z, zIid: c.zIid, questions: c.questions, deff: c.deff, nEff: c.nEff };
});
const out = { generatedAt: new Date().toISOString(), registerId: register.id, registered: register.registered, intercept: frozen.intercept, slope: frozen.slope, firstSampleBets: frozen.firstSampleBets, looked: cache.looked, notScheduled: cache.notScheduled, noPrice: cache.noPrice, bets: rows.length, questions: new Set(rows.map((r) => r.event)).size, from: rows.length ? day(rows[0].close) : null, to: rows.length ? day(rows.at(-1).close) : null, split: rows.length ? day(rows[mid].close) : null, first: firstHalf, second: secondHalf, whole, enough, pass, priceLogLoss: rows.reduce((a, r) => a + loss(r.p, r.yes), 0) / Math.max(1, rows.length), bands };
const header = `// Generated by \`npm run backtest:shrink\` (scripts/backtest-polymarket-shrink.mjs). Do not edit by hand.
import type { CalibrationBand } from "./calibration-results.ts";
type Stat = { bets: number; questions: number; mean: number; se: number; t: number };

export const shrinkResults: { generatedAt: string; registerId: string; registered: string; intercept: number; slope: number; firstSampleBets: number; looked: number; notScheduled: number; noPrice: number; bets: number; questions: number; from: string | null; to: string | null; split: string | null; first: Stat; second: Stat; whole: Stat; enough: boolean; pass: boolean; priceLogLoss: number; bands: CalibrationBand[] } = `;
writeFileSync(here("../src/lib/shrink-results.ts"), `${header}${JSON.stringify(out)};\n`);
const line = (s) => `${s.mean >= 0 ? "+" : ""}${s.mean.toFixed(4)} (t ${s.t.toFixed(1)}, ${s.bets} bets in ${s.questions} questions)`;
console.log(`${out.bets} new scheduled-close bets in ${out.questions} questions, ${out.from} to ${out.to} (${cache.notScheduled} of ${cache.looked} did not close on schedule; ${cache.noPrice} had no price a day ahead).`);
console.log(`Frozen correction: intercept ${frozen.intercept}, slope ${frozen.slope}. Price alone: log loss ${out.priceLogLoss.toFixed(4)}.`);
console.log(`Corrected against price, log loss: 1st half ${line(firstHalf)}  2nd half ${line(secondHalf)}  whole ${line(whole)}  -> ${pass ? "PASS" : enough ? "no pass" : "too few"}`);
for (const b of bands) if (b.n) console.log(`  ${String(Math.round(b.from * 100)).padStart(2)}-${String(Math.round(b.to * 100)).padEnd(3)} ${String(b.n).padStart(4)}  said ${(100 * b.said).toFixed(1).padStart(5)}%  came ${(100 * b.came).toFixed(1).padStart(5)}%  (${b.z >= 0 ? "+" : ""}${b.z.toFixed(1)})`);
