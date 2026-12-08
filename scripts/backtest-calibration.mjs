// Does any simple correction to the price a day ahead predict the outcome
// better than the price itself?
//
//   npm run backtest:calibration
//
// Registered in research/register.json (2026-12-01-better-than-price) before
// any of this data was read. Three corrections are fitted on the first half of
// each exchange's settled bets and judged on the two quarters after it.
//
// Reads public endpoints slowly and stops if an exchange refuses. What is read
// is kept in data/cache. Writes src/lib/calibration-results.ts.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { clusteredBand } from "./cluster-band-lib.mjs";
import { fileURLToPath } from "node:url";

const here = (p) => fileURLToPath(new URL(p, import.meta.url));
const register = JSON.parse(readFileSync(here("../research/register.json"), "utf8")).entries.find((e) => e.id === "2026-12-01-better-than-price");
if (!register) throw new Error("The registered test is missing from research/register.json.");

const K = "https://api.elections.kalshi.com/trade-api/v2";
const GAMMA = "https://gamma-api.polymarket.com";
const CLOB = "https://clob.polymarket.com";
const DAY = 86400;
const DAYS = 45;
const PER_QUESTION = 5;
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
let refused = "";
async function get(url) {
  const res = await fetch(url, { headers: { Accept: "application/json", "User-Agent": "PulseDesk/1.0" }, signal: AbortSignal.timeout(25000) }).catch(() => null);
  if (!res) return null;
  if (res.status === 429 || res.status === 403) {
    refused = new URL(url).host;
    return null;
  }
  return res.ok ? res.json() : null;
}

const cacheDir = here("../data/cache/");
const cacheFile = `${cacheDir}calibration.json`;
if (!existsSync(cacheDir)) mkdirSync(cacheDir, { recursive: true });
const cache = existsSync(cacheFile) ? JSON.parse(readFileSync(cacheFile, "utf8")) : { polymarket: null, kalshi: null };
const save = () => writeFileSync(cacheFile, JSON.stringify(cache));
// The day windows end at the last full UTC day, so a re-run on the same day asks for the same windows.
const today = Math.floor(Date.now() / 1000 / DAY) * DAY;
const iso = (t) => new Date(t * 1000).toISOString().replace(".000", "");

async function polymarket() {
  const picked = [];
  for (let back = 1; back <= DAYS && !refused; back++) {
    const from = today - back * DAY;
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
      if (outcomes.length !== 2 || String(outcomes[0]).toLowerCase() !== "yes" || !tokens[0] || !m.closedTime) continue;
      const first = Number(prices[0]);
      if (!(first >= 0.99 || first <= 0.01)) continue;
      const close = Math.floor(Date.parse(String(m.closedTime).replace(" ", "T").replace(/\+00$/, "Z")) / 1000);
      const start = Math.floor(Date.parse(m.startDate ?? m.createdAt ?? "") / 1000);
      if (!Number.isFinite(close) || !Number.isFinite(start) || close - start < 2 * DAY) continue;
      const event = String(m.events?.[0]?.id ?? m.id);
      if ((perQuestion.get(event) ?? 0) >= PER_QUESTION) continue;
      perQuestion.set(event, (perQuestion.get(event) ?? 0) + 1);
      picked.push({ id: String(m.id), token: tokens[0], close, yes: first >= 0.99, event, volume: Number(m.volumeNum) || 0 });
      taken += 1;
    }
    if (back % 9 === 0) process.stdout.write("·");
  }
  const cases = [];
  let noPrice = 0;
  for (const m of picked) {
    if (refused) break;
    const data = await get(`${CLOB}/prices-history?market=${m.token}&startTs=${m.close - 3 * DAY}&endTs=${m.close - DAY}&fidelity=60`);
    await sleep(330);
    const p = Number((data?.history ?? []).filter((h) => h.t <= m.close - DAY).at(-1)?.p);
    if (!(p > 0 && p < 1)) {
      noPrice += 1;
      continue;
    }
    cases.push({ id: m.id, event: m.event, close: m.close, yes: m.yes, p, volume: m.volume, gap: null });
    if (cases.length % 200 === 0) process.stdout.write(".");
  }
  return { picked: picked.length, noPrice, cases };
}

async function kalshi() {
  const picked = [];
  for (let back = 1; back <= DAYS && !refused; back++) {
    const from = today - back * DAY;
    // A day's list opens with thousands of fifteen-minute crypto bets, so it is read page by page until enough longer-lived ones are found.
    const perQuestion = new Map();
    let taken = 0;
    let cursor = "";
    const day = [];
    for (let page = 0; page < 40 && !refused; page++) {
      const data = await get(`${K}/markets?status=settled&limit=1000&mve_filter=exclude&min_close_ts=${from}&max_close_ts=${from + DAY}${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`);
      await sleep(450);
      if (!data?.markets) break;
      for (const m of data.markets) if ((m.result === "yes" || m.result === "no") && Number(m.volume_fp) >= 1000 && !/^KXMVE/.test(m.ticker) && Date.parse(m.close_time) - Date.parse(m.open_time) >= 2 * DAY * 1000) day.push(m);
      cursor = data.cursor ?? "";
      // Enough questions in hand to fill the day at five apiece, or the end of the day's list.
      if (!cursor || new Set(day.map((m) => m.event_ticker)).size >= 40) break;
    }
    for (const m of day) {
      if (taken >= 40) break;
      if (!(m.result === "yes" || m.result === "no") || Number(m.volume_fp) < 1000 || /^KXMVE/.test(m.ticker)) continue;
      const close = Math.floor(Date.parse(m.close_time) / 1000);
      if (close - Math.floor(Date.parse(m.open_time) / 1000) < 2 * DAY) continue;
      if ((perQuestion.get(m.event_ticker) ?? 0) >= PER_QUESTION) continue;
      perQuestion.set(m.event_ticker, (perQuestion.get(m.event_ticker) ?? 0) + 1);
      picked.push({ id: m.ticker, close, yes: m.result === "yes", event: m.event_ticker, volume: Number(m.volume_fp) || 0 });
      taken += 1;
    }
    if (back % 9 === 0) process.stdout.write("·");
  }
  const cases = [];
  let noPrice = 0;
  for (const m of picked) {
    if (refused) break;
    const data = await get(`${K}/series/${m.event.split("-")[0]}/markets/${m.id}/candlesticks?start_ts=${m.close - DAY - 12 * 3600}&end_ts=${m.close - DAY}&period_interval=60`);
    await sleep(450);
    const candle = (data?.candlesticks ?? []).filter((c) => c.end_period_ts <= m.close - DAY).at(-1);
    const bid = Number(candle?.yes_bid?.close_dollars);
    const ask = Number(candle?.yes_ask?.close_dollars);
    if (!(bid > 0 && ask < 1 && ask >= bid)) {
      noPrice += 1;
      continue;
    }
    cases.push({ id: m.id, event: m.event, close: m.close, yes: m.yes, p: (bid + ask) / 2, volume: m.volume, gap: ask - bid });
    if (cases.length % 200 === 0) process.stdout.write(".");
  }
  return { picked: picked.length, noPrice, cases };
}

for (const [name, read] of [["polymarket", polymarket], ["kalshi", kalshi]]) {
  if (cache[name]) continue;
  process.stdout.write(`${name} `);
  const got = await read();
  if (refused) {
    // Not asked again and not worked around. The exchange is recorded as not sampled; delete data/cache/calibration.json to try another day.
    console.log(`\n${refused} refused a request. ${name} is recorded as not sampled.`);
    cache[name] = { picked: 0, noPrice: 0, cases: [], refused };
    refused = "";
    save();
    continue;
  }
  cache[name] = got;
  save();
  console.log("");
}

// ---- fitting and scoring ------------------------------------------------------
const clamp = (x) => Math.min(0.99, Math.max(0.01, x));
const logit = (p) => Math.log(clamp(p) / (1 - clamp(p)));
const sigmoid = (z) => 1 / (1 + Math.exp(-z));
const loss = (q, yes) => -Math.log(yes ? clamp(q) : 1 - clamp(q));

/** Logistic regression by plain gradient descent, features standardised on the teaching set, with a little shrinkage. */
function fitLogistic(rows, featuresOf) {
  const X = rows.map(featuresOf);
  const k = X[0].length;
  const mean = Array.from({ length: k }, (_, j) => X.reduce((a, x) => a + x[j], 0) / X.length);
  const sd = Array.from({ length: k }, (_, j) => Math.sqrt(X.reduce((a, x) => a + (x[j] - mean[j]) ** 2, 0) / X.length) || 1);
  const Z = X.map((x) => x.map((v, j) => (v - mean[j]) / sd[j]));
  const w = new Array(k).fill(0);
  let b = 0;
  for (let step = 0; step < 4000; step++) {
    const gw = new Array(k).fill(0);
    let gb = 0;
    for (let i = 0; i < rows.length; i++) {
      const err = sigmoid(b + Z[i].reduce((a, v, j) => a + v * w[j], 0)) - (rows[i].yes ? 1 : 0);
      gb += err;
      for (let j = 0; j < k; j++) gw[j] += err * Z[i][j];
    }
    b -= (0.5 * gb) / rows.length;
    for (let j = 0; j < k; j++) w[j] -= 0.5 * (gw[j] / rows.length + 0.001 * w[j]);
  }
  return { predict: (row) => sigmoid(b + featuresOf(row).reduce((a, v, j) => a + ((v - mean[j]) / sd[j]) * w[j], 0)), weights: w.map((x, j) => x / sd[j]), intercept: b - w.reduce((a, x, j) => a + (x * mean[j]) / sd[j], 0) };
}
/** Ten price bands: what came true in each, pulled toward the price where a band is thin, joined in straight lines. */
function fitBanded(rows) {
  const bands = Array.from({ length: 10 }, () => ({ n: 0, yes: 0, sum: 0 }));
  for (const r of rows) {
    const band = bands[Math.min(9, Math.floor(r.p * 10))];
    band.n += 1;
    band.yes += r.yes ? 1 : 0;
    band.sum += r.p;
  }
  const points = [[0, 0]];
  bands.forEach((band, k) => {
    const centre = band.n ? band.sum / band.n : (k + 0.5) / 10;
    points.push([centre, (band.yes + 10 * centre) / (band.n + 10)]);
  });
  points.push([1, 1]);
  points.sort((a, b) => a[0] - b[0]);
  return {
    predict: (row) => {
      for (let i = 1; i < points.length; i++) {
        if (row.p <= points[i][0]) {
          const [x0, y0] = points[i - 1];
          const [x1, y1] = points[i];
          return x1 > x0 ? y0 + ((row.p - x0) / (x1 - x0)) * (y1 - y0) : y1;
        }
      }
      return row.p;
    },
  };
}
/** The average of a per-bet figure, with its standard error by question. */
function blocked(rows, valueOf) {
  const sums = new Map();
  const counts = new Map();
  for (const r of rows) {
    sums.set(r.event, (sums.get(r.event) ?? 0) + valueOf(r));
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

function score(set, venue) {
  // Too few bets to fit anything: reported as not sampled.
  if (set.cases.length < 200) {
    const none = { bets: 0, questions: 0, from: null, to: null, priceLogLoss: 0, priceBrier: 0 };
    return { refused: set.refused ?? null, picked: set.picked, noPrice: set.noPrice, bets: set.cases.length, questions: new Set(set.cases.map((r) => r.event)).size, days: 0, teach: none, check: none, test: none, results: [], bands: [], passed: [] };
  }
  const rows = [...set.cases].sort((a, b) => a.close - b.close);
  const half = Math.floor(rows.length / 2);
  const three = Math.floor((rows.length * 3) / 4);
  const teach = rows.slice(0, half);
  const check = rows.slice(half, three);
  const test = rows.slice(three);
  const day = (t) => new Date(t * 1000).toISOString().slice(0, 10);
  const models = {
    stretched: fitLogistic(teach, (r) => [logit(r.p)]),
    banded: fitBanded(teach),
    "with-depth": fitLogistic(teach, (r) => (venue === "kalshi" ? [logit(r.p), Math.log(1 + r.volume), r.gap ?? 0] : [logit(r.p), Math.log(1 + r.volume)])),
  };
  const part = (list) => ({
    bets: list.length,
    questions: new Set(list.map((r) => r.event)).size,
    from: list.length ? day(list[0].close) : null,
    to: list.length ? day(list.at(-1).close) : null,
    priceLogLoss: list.length ? list.reduce((a, r) => a + loss(r.p, r.yes), 0) / list.length : 0,
    priceBrier: list.length ? list.reduce((a, r) => a + (r.p - (r.yes ? 1 : 0)) ** 2, 0) / list.length : 0,
  });
  const results = Object.entries(models).map(([id, model]) => {
    const against = (list) => blocked(list, (r) => loss(model.predict(r), r.yes) - loss(r.p, r.yes));
    const c = against(check);
    const t = against(test);
    const enough = c.questions >= 60 && t.questions >= 60;
    return { id, check: c, test: t, enough, pass: enough && c.t <= -2 && t.t <= -2, slope: model.weights?.[0] ?? null };
  });
  const bands = Array.from({ length: 10 }, (_, k) => {
    const inBand = rows.filter((r) => Math.min(9, Math.floor(r.p * 10)) === k);
    // How far the share that came true sits from the price, in standard errors counted by question (math fix
    // 2026-12-07: up to PER_QUESTION bets share one question, so they are not independent; see cluster-band-lib.mjs).
    // zIid is the old figure, treating every bet as independent, kept for comparison.
    const c = clusteredBand(inBand.map((r) => ({ cluster: r.event, yes: r.yes, p: r.p })));
    return { from: k / 10, to: (k + 1) / 10, n: c.n, said: c.said, came: c.came, z: c.z, zIid: c.zIid, questions: c.questions, deff: c.deff, nEff: c.nEff };
  });
  return { refused: null, picked: set.picked, noPrice: set.noPrice, bets: rows.length, questions: new Set(rows.map((r) => r.event)).size, days: new Set(rows.map((r) => day(r.close))).size, teach: part(teach), check: part(check), test: part(test), results, bands, passed: results.filter((r) => r.pass).map((r) => r.id) };
}

const out = { generatedAt: new Date().toISOString(), registerId: register.id, registered: register.registered, polymarket: score(cache.polymarket, "polymarket"), kalshi: score(cache.kalshi, "kalshi") };
const header = `// Generated by \`npm run backtest:calibration\` (scripts/backtest-calibration.mjs). Do not edit by hand.
type Stat = { bets: number; questions: number; mean: number; se: number; t: number };
type Part = { bets: number; questions: number; from: string | null; to: string | null; priceLogLoss: number; priceBrier: number };
/** z: the gap in standard errors counted by question (several bets on one question share a design effect deff, so the band counts as nEff = n / deff bets); zIid: the same treating every bet as independent. */
export type CalibrationBand = { from: number; to: number; n: number; said: number; came: number; z: number; zIid?: number; questions?: number; deff?: number; nEff?: number };
export type CalibrationVenue = { refused: string | null; picked: number; noPrice: number; bets: number; questions: number; days: number; teach: Part; check: Part; test: Part; results: Array<{ id: string; check: Stat; test: Stat; enough: boolean; pass: boolean; slope: number | null }>; bands: CalibrationBand[]; passed: string[] };

export const calibration: { generatedAt: string; registerId: string; registered: string; polymarket: CalibrationVenue; kalshi: CalibrationVenue } = `;
const target = here("../src/lib/calibration-results.ts");
writeFileSync(target, `${header}${JSON.stringify(out)};\n`);

for (const venue of ["polymarket", "kalshi"]) {
  const v = out[venue];
  console.log(`\n${venue}: ${v.bets} bets in ${v.questions} questions over ${v.days} days (${v.noPrice} of ${v.picked} had no price a day ahead). Teaching ${v.teach.from} to ${v.teach.to}; checking ${v.check.from} to ${v.check.to}; testing ${v.test.from} to ${v.test.to}.`);
  console.log(`  price alone: log loss ${v.check.priceLogLoss.toFixed(4)} (check) ${v.test.priceLogLoss.toFixed(4)} (test); Brier ${v.check.priceBrier.toFixed(4)} / ${v.test.priceBrier.toFixed(4)}`);
  if (!v.results.length) { console.log(`  not sampled${v.refused ? `: ${v.refused} refused the read` : ": too few bets"}.`); continue; }
  for (const r of v.results) console.log(`  ${r.id.padEnd(11)} log loss against the price: check ${r.check.mean >= 0 ? "+" : ""}${r.check.mean.toFixed(4)} (t ${r.check.t.toFixed(1)}, ${r.check.questions} questions)  test ${r.test.mean >= 0 ? "+" : ""}${r.test.mean.toFixed(4)} (t ${r.test.t.toFixed(1)}, ${r.test.questions} questions)  ${r.pass ? "PASS" : r.enough ? "no" : "too few"}${r.slope != null ? `  slope ${r.slope.toFixed(2)}` : ""}`);
  console.log("  price band: bets, price said, came true (standard errors from the price, by question; as if independent)");
  for (const b of v.bands) console.log(`    ${String(Math.round(b.from * 100)).padStart(2)}-${String(Math.round(b.to * 100)).padEnd(3)} ${String(b.n).padStart(5)}  ${(100 * b.said).toFixed(1).padStart(5)}%  ${(100 * b.came).toFixed(1).padStart(5)}%  (${b.z >= 0 ? "+" : ""}${b.z.toFixed(1)}; ${b.zIid >= 0 ? "+" : ""}${b.zIid.toFixed(1)}, deff ${b.deff.toFixed(2)})`);
  console.log(`  Passed: ${v.passed.join(", ") || "none"}.`);
}
console.log(`\nWrote ${target}`);
