// How accurate has the price a day ahead been on each exchange, by category, and
// does a correction fitted on earlier bets beat it on later ones?
//
//   npm run backtest:accuracy
//
// Registered in research/register.json (2026-12-01-accuracy-audit) before any
// of this data was read. Reads public endpoints slowly, stops if an exchange
// refuses, and keeps what it read in data/cache/accuracy-*.json so a second run
// carries on. Writes src/lib/accuracy-results.ts.
import { createHash } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { clusteredBand } from "./cluster-band-lib.mjs";

const here = (p) => fileURLToPath(new URL(p, import.meta.url));
const register = JSON.parse(readFileSync(here("../research/register.json"), "utf8")).entries.find((e) => e.id === "2026-12-01-accuracy-audit");
if (!register) throw new Error("The registered test is missing from research/register.json.");

const K = "https://api.elections.kalshi.com/trade-api/v2";
const GAMMA = "https://gamma-api.polymarket.com";
const CLOB = "https://clob.polymarket.com";
const DAY = 86400;
const HOUR = 3600;
const ANCHOR = Date.UTC(2026, 11, 1) / 1000;
const SERIES = "KXHIGHNY KXHIGHCHI KXHIGHMIA KXHIGHAUS KXHIGHLAX KXHIGHDEN KXHIGHPHIL KXBTCD KXETHD KXINXU KXNASDAQ100U KXAAAGASW KXAAAGASM KXCPI KXCPIYOY KXCPICORE KXPAYROLLS KXU3 KXFED KXJOBLESSCLAIMS KXGDP KXNFLGAME KXNBAGAME KXMLBGAME KXNHLGAME KXWNBAGAME KXAPRPOTUS KXTSAW KXRT KXSPOTIFYD KXNETFLIXRANKMOVIE KXTNOTEW KXWTIW KXEURUSD KXUSDJPY".split(" ");
const only = process.argv[2];
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const refused = { kalshi: "", polymarket: "" };
async function get(url, venue) {
  if (refused[venue]) return null;
  const res = await fetch(url, { headers: { Accept: "application/json", "User-Agent": "PulseDesk/1.0" }, signal: AbortSignal.timeout(30000) }).catch(() => null);
  if (!res) return null;
  if (res.status === 429 || res.status === 403) {
    refused[venue] = `${new URL(url).host} answered ${res.status}`;
    // Kept with what was read, so a later scoring run still says the read was cut short.
    if (cache[venue]) cache[venue].refused = refused[venue];
    return null;
  }
  return res.ok ? res.json() : res.status === 404 ? { missing: true } : null;
}
const iso = (t) => new Date(t * 1000).toISOString().replace(".000", "");
const stamp = (x) => Math.floor(Date.parse(String(x ?? "").replace(" ", "T").replace(/\+00$/, "Z")) / 1000);

// One file per exchange, so the two halves can be read at the same time without overwriting each other.
const cacheFile = (venue) => here(`../data/cache/accuracy-${venue}.json`);
const cache = {};
for (const venue of ["kalshi", "polymarket"]) if (existsSync(cacheFile(venue))) cache[venue] = JSON.parse(readFileSync(cacheFile(venue), "utf8"));
const save = () => {
  for (const venue of ["kalshi", "polymarket"]) if (cache[venue] && (!only || only === venue)) writeFileSync(cacheFile(venue), JSON.stringify(cache[venue]));
};

const TAGS = [
  ["Sports", ["sports"]],
  ["Crypto", ["crypto"]],
  ["Politics and world", ["politics", "elections", "geopolitics", "world"]],
  ["Economy and markets", ["economy", "finance", "business", "fed"]],
  ["Weather and science", ["weather", "science", "climate & science"]],
];
const tagged = (tags) => {
  const labels = new Set((tags ?? []).map((t) => String(t.label ?? "").toLowerCase()));
  for (const [name, any] of TAGS) if (any.some((x) => labels.has(x))) return name;
  return "Other";
};

async function polymarket() {
  const pm = (cache.polymarket ??= { day: 166, picked: [], looked: 0, closedEarly: 0, young: 0, done: 0, noPrice: 0, cases: [] });
  for (; pm.day <= 345 && !refused.polymarket; pm.day += 1) {
    const from = ANCHOR - pm.day * DAY;
    const perQuestion = new Map();
    let taken = 0;
    for (let offset = 0; offset < 500 && taken < 40; offset += 100) {
      const data = await get(`${GAMMA}/markets?closed=true&limit=100&offset=${offset}&order=id&ascending=true&volume_num_min=1000&include_tag=true&end_date_min=${iso(from)}&end_date_max=${iso(from + DAY)}`, "polymarket");
      await sleep(300);
      if (refused.polymarket) break;
      if (!Array.isArray(data)) break;
      for (const m of data) {
        if (taken >= 40) break;
        let outcomes, prices, tokens;
        try {
          outcomes = JSON.parse(m.outcomes ?? "[]");
          prices = JSON.parse(m.outcomePrices ?? "[]");
          tokens = JSON.parse(m.clobTokenIds ?? "[]");
        } catch {
          continue;
        }
        const won = Number(prices[0]);
        if (outcomes.length !== 2 || !tokens[0] || !(won >= 0.99 || won <= 0.01)) continue;
        const close = stamp(m.closedTime);
        const start = Math.floor(Date.parse(m.startDate ?? m.createdAt ?? "") / 1000);
        const end = Math.floor(Date.parse(m.endDate ?? "") / 1000);
        if (!Number.isFinite(close) || !Number.isFinite(start) || !Number.isFinite(end)) continue;
        pm.looked += 1;
        if (end - start < 2 * DAY) {
          pm.young += 1;
          continue;
        }
        if (close <= end - DAY) {
          pm.closedEarly += 1;
          continue;
        }
        const event = String(m.events?.[0]?.id ?? m.id);
        if ((perQuestion.get(event) ?? 0) >= 5) continue;
        perQuestion.set(event, (perQuestion.get(event) ?? 0) + 1);
        pm.picked.push({ id: String(m.id), token: tokens[0], at: end - DAY, yes: won >= 0.99, block: event, cat: tagged(m.tags) });
        taken += 1;
      }
      if (data.length < 100) break;
    }
    if (pm.day % 10 === 0) {
      save();
      process.stdout.write("·");
    }
  }
  if (refused.polymarket) pm.day -= 0;
  save();
  for (; pm.done < pm.picked.length && !refused.polymarket; pm.done += 1) {
    const m = pm.picked[pm.done];
    const data = await get(`${CLOB}/prices-history?market=${m.token}&startTs=${m.at - 3 * DAY}&endTs=${m.at}&fidelity=60`, "polymarket");
    await sleep(200);
    if (refused.polymarket) break;
    const p = Number((data?.history ?? []).filter((h) => h.t <= m.at).at(-1)?.p);
    if (!(p > 0 && p < 1)) pm.noPrice += 1;
    else pm.cases.push({ at: m.at, yes: m.yes, p, block: m.block, cat: m.cat });
    if (pm.done % 250 === 0) {
      save();
      process.stdout.write(".");
    }
  }
  save();
  console.log(`\nPolymarket: ${pm.cases.length} bets.`);
}

async function kalshi() {
  const k = (cache.kalshi ??= { series: {}, missing: [], listed: false, picked: [], looked: 0, young: 0, done: 0, noQuote: 0, wide: 0, cases: [] });
  if (!k.listed) {
    for (const ticker of SERIES) {
      if (k.series[ticker] || k.missing.includes(ticker) || refused.kalshi) continue;
      const info = await get(`${K}/series/${ticker}`, "kalshi");
      await sleep(700);
      if (refused.kalshi) break;
      if (!info || info.missing || !info.series) {
        k.missing.push(ticker);
        continue;
      }
      const markets = [];
      let cursor = "";
      for (let page = 0; page < 3; page += 1) {
        const data = await get(`${K}/historical/markets?series_ticker=${ticker}&limit=1000${cursor ? `&cursor=${cursor}` : ""}`, "kalshi");
        await sleep(900);
        if (refused.kalshi || !data || !Array.isArray(data.markets)) break;
        for (const m of data.markets) markets.push({ t: m.ticker, e: m.event_ticker, open: stamp(m.open_time), close: stamp(m.close_time), r: m.result });
        cursor = data.cursor ?? "";
        if (!cursor || data.markets.length < 1000) break;
      }
      if (refused.kalshi) break;
      if (!markets.length) {
        k.missing.push(ticker);
        continue;
      }
      k.series[ticker] = { cat: String(info.series.category ?? "Other") || "Other", markets };
      save();
      process.stdout.write("·");
    }
    if (!refused.kalshi) {
      const hash = (s) => createHash("sha1").update(s).digest("hex");
      for (const [ticker, s] of Object.entries(k.series)) {
        const events = new Map();
        for (const m of s.markets) {
          if (m.r !== "yes" && m.r !== "no") continue;
          if (!Number.isFinite(m.open) || !Number.isFinite(m.close)) continue;
          k.looked += 1;
          if (m.close - m.open < 30 * HOUR) {
            k.young += 1;
            continue;
          }
          if (!events.has(m.e)) events.set(m.e, []);
          events.get(m.e).push(m);
        }
        for (const list of events.values()) {
          list.sort((a, b) => (hash(a.t) < hash(b.t) ? -1 : 1));
          for (const m of list.slice(0, 5)) k.picked.push({ t: m.t, close: m.close, yes: m.r === "yes", block: `${ticker}|${Math.floor(m.close / DAY)}`, cat: s.cat });
        }
        delete s.markets;
      }
      k.picked.sort((a, b) => a.close - b.close || (a.t < b.t ? -1 : 1));
      k.listed = true;
      save();
    }
  }
  // Amended 2026-12-01 (see afterFirstRun in the register): the batch endpoint holds only the last week, so a
  // sample of 4,000 markets, the lowest by SHA-1 of the ticker, is read one at a time from the historical endpoint.
  if (k.listed && !k.sample) {
    const hash = (s) => createHash("sha1").update(s).digest("hex");
    k.sample = [...k.picked].sort((a, b) => (hash(a.t) < hash(b.t) ? -1 : 1)).slice(0, 4000);
    k.firstRead = { cases: k.cases.length, noQuote: k.noQuote, wide: k.wide };
    Object.assign(k, { done: 0, noQuote: 0, wide: 0, cases: [], failed: 0 });
    save();
  }
  for (; k.listed && k.done < k.sample.length && !refused.kalshi; k.done += 1) {
    const m = k.sample[k.done];
    const at = m.close - 24 * HOUR;
    const data = await get(`${K}/historical/markets/${m.t}/candlesticks?period_interval=60&start_ts=${at - 7 * HOUR}&end_ts=${at}`, "kalshi");
    await sleep(750);
    if (refused.kalshi) break;
    if (!data || data.missing) k.failed += 1;
    const candle = (data?.candlesticks ?? []).filter((c) => c.end_period_ts <= at && c.end_period_ts > at - 6 * HOUR).at(-1);
    const bid = Number(candle?.yes_bid?.close);
    const ask = Number(candle?.yes_ask?.close);
    if (!candle || !Number.isFinite(bid) || !Number.isFinite(ask) || !(ask > 0)) k.noQuote += 1;
    else if (ask - bid > 0.1) k.wide += 1;
    else k.cases.push({ at, yes: m.yes, p: (bid + ask) / 2, block: m.block, cat: m.cat });
    if (k.done % 100 === 0) {
      save();
      process.stdout.write(".");
    }
  }
  if (k.listed && k.sample && k.done >= k.sample.length) delete k.refused;
  save();
  console.log(`\nKalshi: ${k.cases.length} bets.`);
}

if (only !== "score") {
  if (only !== "polymarket") await kalshi();
  if (only !== "kalshi") await polymarket();
}

// ---- scoring ----
const clamp = (x) => Math.min(0.995, Math.max(0.005, x));
const logit = (p) => Math.log(clamp(p) / (1 - clamp(p)));
const sig = (z) => 1 / (1 + Math.exp(-z));
const loss = (q, yes) => -Math.log(yes ? clamp(q) : 1 - clamp(q));

/** Logistic fit of outcome on the price's log-odds, with one intercept per group. Returns { shifts, b }. */
function fit(rows, groupOf) {
  const groups = [...new Set(rows.map(groupOf))];
  const index = new Map(groups.map((g, i) => [g, i]));
  const n = groups.length + 1;
  const w = new Array(n).fill(0);
  w[n - 1] = 1;
  for (let step = 0; step < 50; step += 1) {
    const grad = new Array(n).fill(0);
    const hess = Array.from({ length: n }, () => new Array(n).fill(0));
    for (const r of rows) {
      const g = index.get(groupOf(r));
      const x = logit(r.p);
      const q = sig(w[g] + w[n - 1] * x);
      const e = (r.yes ? 1 : 0) - q;
      const v = q * (1 - q);
      grad[g] += e;
      grad[n - 1] += e * x;
      hess[g][g] += v;
      hess[g][n - 1] += v * x;
      hess[n - 1][g] += v * x;
      hess[n - 1][n - 1] += v * x * x;
    }
    for (let i = 0; i < n; i += 1) hess[i][i] += 1e-6;
    // Solve hess * d = grad.
    const a = hess.map((row, i) => [...row, grad[i]]);
    for (let i = 0; i < n; i += 1) {
      let best = i;
      for (let j = i + 1; j < n; j += 1) if (Math.abs(a[j][i]) > Math.abs(a[best][i])) best = j;
      [a[i], a[best]] = [a[best], a[i]];
      for (let j = i + 1; j < n; j += 1) {
        const f = a[j][i] / a[i][i];
        for (let c = i; c <= n; c += 1) a[j][c] -= f * a[i][c];
      }
    }
    const d = new Array(n).fill(0);
    for (let i = n - 1; i >= 0; i -= 1) {
      let s = a[i][n];
      for (let j = i + 1; j < n; j += 1) s -= a[i][j] * d[j];
      d[i] = s / a[i][i];
    }
    let moved = 0;
    for (let i = 0; i < n; i += 1) {
      w[i] += d[i];
      moved += Math.abs(d[i]);
    }
    if (moved < 1e-8) break;
  }
  return { shifts: Object.fromEntries(groups.map((g, i) => [g, w[i]])), b: w[n - 1] };
}

function blocked(rows, gain) {
  const sums = new Map();
  const counts = new Map();
  for (const r of rows) {
    sums.set(r.block, (sums.get(r.block) ?? 0) + gain(r));
    counts.set(r.block, (counts.get(r.block) ?? 0) + 1);
  }
  const n = rows.length;
  if (sums.size < 3) return { bets: n, blocks: sums.size, mean: 0, se: 0, t: 0 };
  const mean = [...sums.values()].reduce((x, y) => x + y, 0) / n;
  let v = 0;
  for (const [block, sum] of sums) v += (sum - mean * counts.get(block)) ** 2;
  const se = Math.sqrt((v * sums.size) / (sums.size - 1)) / n;
  return { bets: n, blocks: sums.size, mean, se, t: se > 0 ? mean / se : 0 };
}

const bandsOf = (rows) =>
  Array.from({ length: 10 }, (_, i) => {
    const inBand = rows.filter((r) => r.p >= i / 10 && (i === 9 ? r.p <= 1 : r.p < (i + 1) / 10));
    const n = inBand.length;
    const said = n ? inBand.reduce((a, r) => a + r.p, 0) / n : 0;
    const came = n ? inBand.filter((r) => r.yes).length / n : 0;
    const se = n ? Math.sqrt(Math.max(said * (1 - said), 1e-9) / n) : 0;
    const zIid = se > 0 ? (came - said) / se : 0;
    // Math fix 2026-12-07: up to 5 bets share one question (block), so z is counted by question: the independent-bet
    // z divided by the square root of the band's design effect (cluster-band-lib.mjs). zIid is the old figure.
    const c = clusteredBand(inBand.map((r) => ({ cluster: r.block, yes: r.yes, p: r.p })));
    return { from: i / 10, to: (i + 1) / 10, n, said, came, z: zIid / Math.sqrt(c.deff), zIid, questions: c.questions, deff: c.deff, nEff: c.nEff };
  });
const day = (t) => new Date(t * 1000).toISOString().slice(0, 10);

function score(venue, raw, dropped) {
  const rows = [...(raw ?? [])].sort((a, b) => a.at - b.at);
  const third = Math.floor(rows.length / 3);
  const teach = rows.slice(0, third);
  const check = rows.slice(third, 2 * third);
  const test = rows.slice(2 * third);
  const part = (list) => ({ bets: list.length, from: list.length ? day(list[0].at) : null, to: list.length ? day(list.at(-1).at) : null });
  const corrections = [];
  if (teach.length >= 50) {
    const pooled = fit(teach, () => "all");
    const counts = new Map();
    for (const r of teach) counts.set(r.cat, (counts.get(r.cat) ?? 0) + 1);
    const big = new Set([...counts].filter(([, n]) => n >= 150).map(([c]) => c));
    const byCat = fit(teach, (r) => (big.has(r.cat) ? r.cat : "rest"));
    const make = (id, model, groupOf) => {
      const q = (r, a, b) => sig(a + b * logit(r.p));
      const a = (r) => model.shifts[groupOf(r)] ?? model.shifts.rest ?? model.shifts.all ?? 0;
      const gain = (r) => loss(r.p, r.yes) - loss(q(r, a(r), model.b), r.yes);
      const back = (r) => loss(r.p, r.yes) - loss(q(r, -a(r), 1 / model.b), r.yes);
      const c = blocked(check, gain);
      const t = blocked(test, gain);
      const pc = blocked(check, back);
      const pt = blocked(test, back);
      const enough = c.bets >= 200 && t.bets >= 200 && c.blocks >= 40 && t.blocks >= 40;
      const placeboPass = enough && pc.t >= 2 && pt.t >= 2;
      return { id, b: model.b, shifts: model.shifts, check: c, test: t, placebo: { check: pc.t, test: pt.t, pass: placeboPass }, enough, pass: enough && c.t >= 2 && t.t >= 2 && !placeboPass };
    };
    corrections.push(make("recalibrated", pooled, () => "all"));
    corrections.push(make("by-category", byCat, (r) => (big.has(r.cat) ? r.cat : "rest")));
  }
  const passed = corrections.filter((c) => c.pass).sort((a, b) => b.test.mean - a.test.mean);
  const cats = [...new Set(rows.map((r) => r.cat))].sort();
  return {
    refused: refused[venue] || cache[venue]?.refused || null,
    dropped,
    bets: rows.length,
    blocks: new Set(rows.map((r) => r.block)).size,
    from: rows.length ? day(rows[0].at) : null,
    to: rows.length ? day(rows.at(-1).at) : null,
    priceLogLoss: rows.length ? rows.reduce((a, r) => a + loss(r.p, r.yes), 0) / rows.length : 0,
    brier: rows.length ? rows.reduce((a, r) => a + (r.p - (r.yes ? 1 : 0)) ** 2, 0) / rows.length : 0,
    teach: part(teach),
    check: part(check),
    test: part(test),
    corrections,
    use: passed[0]?.id ?? null,
    bands: bandsOf(rows),
    categories: cats.map((cat) => {
      const list = rows.filter((r) => r.cat === cat);
      return { category: cat, bets: list.length, bands: bandsOf(list) };
    }),
  };
}

const pm = cache.polymarket ?? {};
const ks = cache.kalshi ?? {};
const result = {
  generatedAt: new Date().toISOString(),
  registerId: register.id,
  registered: register.registered,
  polymarket: score("polymarket", pm.cases, { looked: pm.looked ?? 0, young: pm.young ?? 0, closedEarly: pm.closedEarly ?? 0, noPrice: pm.noPrice ?? 0, wide: 0, unread: (pm.picked?.length ?? 0) - (pm.done ?? 0), missing: [] }),
  kalshi: score("kalshi", ks.cases, { looked: ks.looked ?? 0, young: ks.young ?? 0, closedEarly: 0, noPrice: ks.noQuote ?? 0, wide: ks.wide ?? 0, unread: (ks.sample?.length ?? 0) - (ks.done ?? 0), missing: ks.missing ?? [] }),
};
writeFileSync(here("../src/lib/accuracy-results.ts"), `// Generated by \`npm run backtest:accuracy\` (scripts/backtest-accuracy.mjs). Do not edit by hand.
type Stat = { bets: number; blocks: number; mean: number; se: number; t: number };
type Part = { bets: number; from: string | null; to: string | null };
/** z: the gap in standard errors counted by question (design effect deff, effective size nEff = n / deff); zIid: the same treating every bet as independent. */
export type AccuracyBand = { from: number; to: number; n: number; said: number; came: number; z: number; zIid?: number; questions?: number; deff?: number; nEff?: number };
export type AccuracyCorrection = { id: string; b: number; shifts: Record<string, number>; check: Stat; test: Stat; placebo: { check: number; test: number; pass: boolean }; enough: boolean; pass: boolean };
export type AccuracyVenue = { refused: string | null; dropped: { looked: number; young: number; closedEarly: number; noPrice: number; wide: number; unread: number; missing: string[] }; bets: number; blocks: number; from: string | null; to: string | null; priceLogLoss: number; brier: number; teach: Part; check: Part; test: Part; corrections: AccuracyCorrection[]; use: string | null; bands: AccuracyBand[]; categories: Array<{ category: string; bets: number; bands: AccuracyBand[] }> };

export const accuracy: { generatedAt: string; registerId: string; registered: string; polymarket: AccuracyVenue; kalshi: AccuracyVenue } = ${JSON.stringify(result)};\n`);
for (const venue of ["kalshi", "polymarket"]) {
  const v = result[venue];
  console.log(`\n${venue}: ${v.bets} bets in ${v.blocks} blocks, ${v.from} to ${v.to}. Price log loss ${v.priceLogLoss.toFixed(4)}, Brier ${v.brier.toFixed(4)}.${v.refused ? ` REFUSED: ${v.refused}.` : ""} Dropped: ${JSON.stringify(v.dropped)}`);
  for (const b of v.bands) if (b.n) console.log(`  ${String(Math.round(b.from * 100)).padStart(3)}-${String(Math.round(b.to * 100)).padEnd(3)} n ${String(b.n).padStart(5)}  priced ${(100 * b.said).toFixed(1).padStart(5)}  came ${(100 * b.came).toFixed(1).padStart(5)}  z ${b.z.toFixed(1)} (as if independent ${b.zIid.toFixed(1)}, deff ${b.deff.toFixed(2)})`);
  for (const c of v.corrections) console.log(`  ${c.id}: slope ${c.b.toFixed(3)}, shifts ${JSON.stringify(Object.fromEntries(Object.entries(c.shifts).map(([k, x]) => [k, Number(x.toFixed(3))])))}\n    check gain ${c.check.mean.toFixed(4)} (t ${c.check.t.toFixed(1)}, ${c.check.bets} bets, ${c.check.blocks} blocks); test gain ${c.test.mean.toFixed(4)} (t ${c.test.t.toFixed(1)}); placebo t ${c.placebo.check.toFixed(1)} / ${c.placebo.test.toFixed(1)} -> ${c.pass ? "PASS" : c.enough ? "no pass" : "too few"}`);
  console.log(`  categories: ${v.categories.map((c) => `${c.category} ${c.bets}`).join(", ")}`);
}
