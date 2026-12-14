// Does a bet's recent price trend, or a surge of public attention on the
// outcome it names, say which way its price is wrong?
//
//   npm run backtest:bettrend
//
// Registered in research/register.json (2026-12-01-bet-trend-attention) before
// any of this data was read. News tone is not tested: the one free archive of
// it refused requests. Attention is Wikipedia page views.
//
// Reads public endpoints slowly and stops if an exchange refuses. What is read
// is kept in data/cache, so a re-run asks nothing. Writes src/lib/bet-trend-results.ts.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { refuseAtStart } from "./refused-guard.mjs";
// dataaudit9 stage B: wikimedia.org is on the refused list (scope everywhere): stop before any request.
refuseAtStart(["wikimedia.org"], "backtest-bet-trend.mjs");

const here = (p) => fileURLToPath(new URL(p, import.meta.url));
const register = JSON.parse(readFileSync(here("../research/register.json"), "utf8")).entries.find((e) => e.id === "2026-12-01-bet-trend-attention");
if (!register) throw new Error("The registered test is missing from research/register.json.");

const K = "https://api.elections.kalshi.com/trade-api/v2";
const GAMMA = "https://gamma-api.polymarket.com";
const CLOB = "https://clob.polymarket.com";
const DAY = 86400;
const MIN_LIFE = 6 * DAY;
const MIN_MOVE = 0.02;
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
let refused = "";
async function get(url, agent = "PulseDesk/1.0") {
  const res = await fetch(url, { headers: { Accept: "application/json", "User-Agent": agent }, signal: AbortSignal.timeout(25000) }).catch(() => null);
  if (!res) return null;
  if (res.status === 429 || res.status === 403) {
    refused = new URL(url).host;
    return null;
  }
  return res.ok ? res.json() : null;
}

const cacheDir = here("../data/cache/");
const cacheFile = `${cacheDir}bet-trend.json`;
if (!existsSync(cacheDir)) mkdirSync(cacheDir, { recursive: true });
const cache = existsSync(cacheFile) ? JSON.parse(readFileSync(cacheFile, "utf8")) : { polymarket: null, kalshi: null, views: null };
const save = () => writeFileSync(cacheFile, JSON.stringify(cache));

async function polymarket() {
  const picked = [];
  let scanned = 0;
  for (let page = 0; page < 220 && picked.length < 900 && !refused; page++) {
    const data = await get(`${GAMMA}/markets?closed=true&limit=100&offset=${page * 100}&order=closedTime&ascending=false&volume_num_min=10000`);
    if (!Array.isArray(data) || !data.length) break;
    for (const m of data) {
      scanned += 1;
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
      if (!Number.isFinite(close) || !Number.isFinite(start) || close - start < MIN_LIFE) continue;
      picked.push({ id: String(m.id), token: tokens[0], close, yes: first >= 0.99, event: String(m.events?.[0]?.id ?? m.id), title: String(m.events?.[0]?.title ?? m.question ?? ""), label: String(m.groupItemTitle ?? "") });
      if (picked.length >= 900) break;
    }
    if (page % 20 === 19) process.stdout.write("·");
    await sleep(350);
  }
  const cases = [];
  let noPrice = 0;
  for (const m of picked) {
    if (refused) break;
    const data = await get(`${CLOB}/prices-history?market=${m.token}&startTs=${m.close - 5 * DAY}&endTs=${m.close - DAY}&fidelity=60`);
    await sleep(350);
    const history = data?.history ?? [];
    const at = (t, slack) => history.filter((h) => h.t <= t && h.t >= t - slack).at(-1)?.p;
    const p1 = Number(at(m.close - DAY, DAY / 2));
    const p4 = Number(at(m.close - 4 * DAY, DAY));
    if (!(p1 > 0 && p1 < 1 && p4 > 0 && p4 < 1)) {
      noPrice += 1;
      continue;
    }
    cases.push({ id: m.id, event: m.event, title: m.title, label: m.label, close: m.close, yes: m.yes, p1, p4 });
    if (cases.length % 100 === 0) process.stdout.write(".");
  }
  return { scanned, picked: picked.length, noPrice, cases };
}

async function kalshi() {
  const now = Math.floor(Date.now() / 1000);
  const picked = [];
  let scanned = 0;
  let cursor = "";
  for (let page = 0; page < 80 && picked.length < 600 && !refused; page++) {
    const data = await get(`${K}/markets?status=settled&limit=1000&mve_filter=exclude&max_close_ts=${now - 2 * 3600}&min_close_ts=${now - 60 * DAY}${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`);
    if (!data?.markets) break;
    for (const m of data.markets) {
      scanned += 1;
      if (!(m.result === "yes" || m.result === "no") || Number(m.volume_fp) < 1000 || /^KXMVE/.test(m.ticker)) continue;
      const close = Math.floor(Date.parse(m.close_time) / 1000);
      if (close - Math.floor(Date.parse(m.open_time) / 1000) < MIN_LIFE) continue;
      picked.push({ id: m.ticker, close, yes: m.result === "yes", event: m.event_ticker, title: String(m.title ?? ""), label: String(m.yes_sub_title ?? "") });
      if (picked.length >= 600) break;
    }
    cursor = data.cursor ?? "";
    if (!cursor) break;
    await sleep(450);
  }
  const cases = [];
  let noPrice = 0;
  for (const m of picked) {
    if (refused) break;
    const series = m.event.split("-")[0];
    const data = await get(`${K}/series/${series}/markets/${m.id}/candlesticks?start_ts=${m.close - 5 * DAY}&end_ts=${m.close - DAY}&period_interval=60`);
    await sleep(450);
    const candles = data?.candlesticks ?? [];
    const at = (t, slack) => {
      const c = candles.filter((x) => x.end_period_ts <= t && x.end_period_ts >= t - slack).at(-1);
      const bid = Number(c?.yes_bid?.close_dollars);
      const ask = Number(c?.yes_ask?.close_dollars);
      return bid > 0 && ask < 1 && ask >= bid && ask - bid <= 0.2 ? (bid + ask) / 2 : NaN;
    };
    const p1 = at(m.close - DAY, DAY / 2);
    const p4 = at(m.close - 4 * DAY, DAY);
    if (!(p1 > 0 && p1 < 1 && p4 > 0 && p4 < 1)) {
      noPrice += 1;
      continue;
    }
    cases.push({ id: m.id, event: m.event, title: m.title, label: m.label, close: m.close, yes: m.yes, p1, p4 });
    if (cases.length % 100 === 0) process.stdout.write(".");
  }
  return { scanned, picked: picked.length, noPrice, cases };
}

/** Daily page views by people for every outcome name that is the exact title of an article. */
async function views(labels, from, to) {
  const day = (t) => new Date(t * 1000).toISOString().slice(0, 10).replace(/-/g, "");
  const out = {};
  for (const label of labels) {
    if (refused) break;
    const data = await get(`https://wikimedia.org/api/rest_v1/metrics/pageviews/per-article/en.wikipedia/all-access/user/${encodeURIComponent(label.replace(/ /g, "_"))}/daily/${day(from)}/${day(to)}`, "PulseDesk/1.0 (research script; one read per article)");
    await sleep(200);
    if (data?.items?.length) out[label] = Object.fromEntries(data.items.map((item) => [item.timestamp.slice(0, 8), item.views]));
  }
  return out;
}

if (!cache.polymarket) {
  process.stdout.write("Polymarket ");
  cache.polymarket = await polymarket();
  if (refused) throw new Error(`${refused} refused a request. Stopped; nothing was saved for it.`);
  save();
  console.log("");
}
if (!cache.kalshi) {
  process.stdout.write("Kalshi ");
  cache.kalshi = await kalshi();
  if (refused) throw new Error(`${refused} refused a request. Stopped; nothing was saved for it.`);
  save();
  console.log("");
}
const all = [...cache.polymarket.cases.map((c) => ({ ...c, venue: "polymarket" })), ...cache.kalshi.cases.map((c) => ({ ...c, venue: "kalshi" }))];
// A name of two or more words, letters only: one word is too often something else.
const named = (label) => /^[A-Z][\p{L}.'-]+( [\p{L}.'-]+){1,3}$/u.test(label.trim());
if (!cache.views) {
  const labels = [...new Set(all.map((c) => c.label.trim()).filter(named))];
  process.stdout.write(`Wikipedia (${labels.length} names) `);
  cache.views = await views(labels, Math.min(...all.map((c) => c.close)) - 11 * DAY, Math.max(...all.map((c) => c.close)));
  if (refused) {
    // The page-view source refused. It is not asked again and not worked around: the attention test is recorded as not run.
    console.log(`\n${refused} refused a request. The attention test is recorded as not run.`);
    cache.views = {};
    cache.viewsRefused = refused;
    refused = "";
  }
  save();
  console.log("");
}

// ---- scoring ---------------------------------------------------------------
/** Sum by question, so bets that move together count as one block. */
function blocked(items) {
  const blocks = new Map();
  for (const item of items) blocks.set(item.block, (blocks.get(item.block) ?? 0) + item.value);
  const n = items.length;
  if (blocks.size < 3 || !n) return { markets: n, questions: blocks.size, mean: 0, se: 0, t: 0 };
  const sums = [...blocks.values()];
  const mean = sums.reduce((a, b) => a + b, 0) / n;
  // Each block's sum less its share of the mean; the usual block standard error of an average.
  const counts = new Map();
  for (const item of items) counts.set(item.block, (counts.get(item.block) ?? 0) + 1);
  let v = 0;
  for (const [block, sum] of blocks) v += (sum - mean * counts.get(block)) ** 2;
  const se = Math.sqrt((v * blocks.size) / (blocks.size - 1)) / n;
  return { markets: n, questions: blocks.size, mean, se, t: se > 0 ? mean / se : 0 };
}
function seeded(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let x = Math.imul(state ^ (state >>> 15), 1 | state);
    x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
}
const halves = (cases) => {
  const sorted = [...cases].sort((a, b) => a.close - b.close);
  const mid = Math.floor(sorted.length / 2);
  return [sorted.slice(0, mid), sorted.slice(mid)];
};

// T1: side with the move.
const trendItems = (cases, flip = () => 1) => cases.filter((c) => Math.abs(c.p1 - c.p4) >= MIN_MOVE).map((c) => ({ block: c.event, value: Math.sign(c.p1 - c.p4) * flip(c.event) * ((c.yes ? 1 : 0) - c.p1) }));
function trend(cases) {
  const moved = cases.filter((c) => Math.abs(c.p1 - c.p4) >= MIN_MOVE);
  const [a, b] = halves(moved);
  const first = blocked(trendItems(a));
  const second = blocked(trendItems(b));
  const whole = blocked(trendItems(moved));
  // Placebo: each question's direction is flipped or not by a coin, which removes any link between move and outcome.
  const random = seeded(4242);
  let crossed = 0;
  const runs = 500;
  for (let run = 0; run < runs; run++) {
    const coin = new Map();
    const flip = (event) => {
      if (!coin.has(event)) coin.set(event, random() < 0.5 ? -1 : 1);
      return coin.get(event);
    };
    if (Math.abs(blocked(trendItems(moved, flip)).t) >= 2) crossed += 1;
  }
  const enough = first.questions >= 40 && second.questions >= 40;
  const pass = enough && Math.abs(first.t) >= 2 && Math.abs(second.t) >= 2 && Math.sign(first.mean) === Math.sign(second.mean);
  return { seen: cases.length, moved: moved.length, from: moved.length ? new Date(Math.min(...moved.map((c) => c.close)) * 1000).toISOString().slice(0, 10) : null, to: moved.length ? new Date(Math.max(...moved.map((c) => c.close)) * 1000).toISOString().slice(0, 10) : null, first, second, whole, enough, pass, placeboShare: crossed / runs };
}

// T2: attention surge.
function surgeOf(c) {
  const series = cache.views[c.label.trim()];
  if (!series) return null;
  const day = (k) => series[new Date((c.close - k * DAY) * 1000).toISOString().slice(0, 10).replace(/-/g, "")];
  const late = [1, 2].map(day);
  const early = [3, 4, 5, 6, 7, 8, 9].map(day);
  if (late.some((v) => v == null) || early.filter((v) => v != null).length < 5) return null;
  const mean = (list) => list.filter((v) => v != null).reduce((x, y) => x + y, 0) / list.filter((v) => v != null).length;
  const base = mean(early);
  return base > 0 && mean(late) > 0 ? Math.log(mean(late) / base) : null;
}
function attention(cases) {
  const withSurge = cases.map((c) => ({ ...c, surge: surgeOf(c) })).filter((c) => c.surge != null);
  const gapOf = (list, surgeFor = (c) => c.surge) => {
    const ranked = [...list].sort((a, b) => surgeFor(a) - surgeFor(b));
    const third = Math.floor(ranked.length / 3);
    if (third < 5) return { markets: list.length, questions: new Set(list.map((c) => c.event)).size, mean: 0, se: 0, t: 0 };
    const low = blocked(ranked.slice(0, third).map((c) => ({ block: c.event, value: (c.yes ? 1 : 0) - c.p1 })));
    const high = blocked(ranked.slice(-third).map((c) => ({ block: c.event, value: (c.yes ? 1 : 0) - c.p1 })));
    const se = Math.sqrt(low.se ** 2 + high.se ** 2);
    return { markets: list.length, questions: new Set(list.map((c) => c.event)).size, mean: high.mean - low.mean, se, t: se > 0 ? (high.mean - low.mean) / se : 0 };
  };
  const [a, b] = halves(withSurge);
  const first = gapOf(a);
  const second = gapOf(b);
  const whole = gapOf(withSurge);
  const random = seeded(777);
  let crossed = 0;
  const runs = 500;
  for (let run = 0; run < runs; run++) {
    // The surge values are dealt out again at random between markets.
    const dealt = withSurge.map((c) => c.surge).sort(() => random() - 0.5);
    const map = new Map(withSurge.map((c, k) => [c.id, dealt[k]]));
    if (Math.abs(gapOf(withSurge, (c) => map.get(c.id)).t) >= 2) crossed += 1;
  }
  const enough = first.questions >= 30 && second.questions >= 30;
  const pass = enough && Math.abs(first.t) >= 2 && Math.abs(second.t) >= 2 && Math.sign(first.mean) === Math.sign(second.mean);
  return { refused: cache.viewsRefused ?? null, named: cases.filter((c) => named(c.label)).length, matched: withSurge.length, articles: Object.keys(cache.views).length, first, second, whole, enough, pass, placeboShare: crossed / runs };
}

const out = {
  generatedAt: new Date().toISOString(),
  registerId: register.id,
  registered: register.registered,
  minMove: MIN_MOVE,
  polymarket: { scanned: cache.polymarket.scanned, picked: cache.polymarket.picked, noPrice: cache.polymarket.noPrice, trend: trend(cache.polymarket.cases) },
  kalshi: { scanned: cache.kalshi.scanned, picked: cache.kalshi.picked, noPrice: cache.kalshi.noPrice, trend: trend(cache.kalshi.cases) },
  attention: attention(all),
};
out.placeboClean = out.polymarket.trend.placeboShare <= 0.08 && out.kalshi.trend.placeboShare <= 0.08 && out.attention.placeboShare <= 0.08;
out.passed = out.placeboClean ? [out.polymarket.trend.pass && "Polymarket trend", out.kalshi.trend.pass && "Kalshi trend", out.attention.pass && "attention"].filter(Boolean) : [];

const header = `// Generated by \`npm run backtest:bettrend\` (scripts/backtest-bet-trend.mjs). Do not edit by hand.
type Stat = { markets: number; questions: number; mean: number; se: number; t: number };
type Trend = { seen: number; moved: number; from: string | null; to: string | null; first: Stat; second: Stat; whole: Stat; enough: boolean; pass: boolean; placeboShare: number };
type Venue = { scanned: number; picked: number; noPrice: number; trend: Trend };

export const betTrend: { generatedAt: string; registerId: string; registered: string; minMove: number; polymarket: Venue; kalshi: Venue; attention: { refused: string | null; named: number; matched: number; articles: number; first: Stat; second: Stat; whole: Stat; enough: boolean; pass: boolean; placeboShare: number }; placeboClean: boolean; passed: string[] } = `;
const target = here("../src/lib/bet-trend-results.ts");
writeFileSync(target, `${header}${JSON.stringify(out)};\n`);

const c = (x) => `${x >= 0 ? "+" : "-"}${Math.abs(100 * x).toFixed(1)}c`;
const line = (s) => `${c(s.mean)} (t ${s.t.toFixed(1)}, ${s.markets} bets in ${s.questions} questions)`;
for (const venue of ["polymarket", "kalshi"]) {
  const v = out[venue];
  console.log(`\n${venue}: scanned ${v.scanned}, ${v.picked} open six days or more, ${v.noPrice} without both prices, ${v.trend.seen} usable, ${v.trend.moved} moved 2 points or more (${v.trend.from} to ${v.trend.to}).`);
  console.log(`  T1 siding with the move: 1st half ${line(v.trend.first)}  2nd half ${line(v.trend.second)}  whole ${line(v.trend.whole)}  ${v.trend.pass ? "PASS" : v.trend.enough ? "no pass" : "too few"}.  Placebo crossed on ${(100 * v.trend.placeboShare).toFixed(1)}%.`);
}
const a = out.attention;
console.log(`\nT2 attention: ${a.named} bets name something with two or more words, ${a.articles} names are articles, ${a.matched} bets have a full run of views.`);
console.log(`  top third of surge minus bottom third: 1st half ${line(a.first)}  2nd half ${line(a.second)}  whole ${line(a.whole)}  ${a.pass ? "PASS" : a.enough ? "no pass" : "too few"}.  Placebo crossed on ${(100 * a.placeboShare).toFixed(1)}%.`);
console.log(`\nMeasure ${out.placeboClean ? "clean" : "FAULTY"}. Passed: ${out.passed.join(", ") || "none"}.`);
console.log(`Wrote ${target}`);
