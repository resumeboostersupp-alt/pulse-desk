// In a one-winner question the chances must add to 100. Do the quoted prices,
// made to add up, predict the result better than the prices as quoted?
//
//   npm run backtest:fields
//
// Registered in research/register.json (2026-12-01-field-coherence) before any
// of this data was read. Writes src/lib/field-coherence-results.ts.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const here = (p) => fileURLToPath(new URL(p, import.meta.url));
const register = JSON.parse(readFileSync(here("../research/register.json"), "utf8")).entries.find((e) => e.id === "2026-12-01-field-coherence");
if (!register) throw new Error("The registered test is missing from research/register.json.");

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
const stamp = (x) => Math.floor(Date.parse(String(x ?? "").replace(" ", "T").replace(/\+00$/, "Z")) / 1000);

const cacheFile = here("../data/cache/field-coherence.json");
let cache = existsSync(cacheFile) ? JSON.parse(readFileSync(cacheFile, "utf8")) : null;
if (!cache) {
  const picked = [];
  let looked = 0;
  for (let offset = 0; offset < 3000 && picked.length < 400; offset += 100) {
    const data = await get(`${GAMMA}/events?closed=true&limit=100&offset=${offset}&order=volume&ascending=false&end_date_min=${iso(ANCHOR - 180 * DAY)}&end_date_max=${iso(ANCHOR)}`);
    await sleep(400);
    if (!Array.isArray(data) || !data.length) break;
    for (const event of data) {
      if (picked.length >= 400) break;
      if (event.negRisk !== true || !(Number(event.volume) >= 50000)) continue;
      const markets = [];
      let bad = false;
      for (const m of event.markets ?? []) {
        let outcomes, prices, tokens;
        try {
          outcomes = JSON.parse(m.outcomes ?? "[]");
          prices = JSON.parse(m.outcomePrices ?? "[]");
          tokens = JSON.parse(m.clobTokenIds ?? "[]");
        } catch {
          bad = true;
          break;
        }
        // An outcome that never traded and was never resolved is a placeholder, not part of the question.
        if (m.closed !== true || !m.closedTime) continue;
        const won = Number(prices[0]);
        const close = stamp(m.closedTime);
        if (outcomes.length !== 2 || !tokens[0] || !(won >= 0.99 || won <= 0.01) || !Number.isFinite(close)) {
          bad = true;
          break;
        }
        markets.push({ id: String(m.id), token: tokens[0], close, yes: won >= 0.99 });
      }
      if (bad || markets.length < 3 || markets.length > 40 || markets.filter((m) => m.yes).length !== 1) continue;
      looked += 1;
      const at = markets.find((m) => m.yes).close - DAY;
      const open = markets.filter((m) => m.close > at);
      if (open.length < 2) continue;
      picked.push({ id: String(event.id), close: at + DAY, at, open });
    }
    process.stdout.write("·");
  }
  const events = [];
  let noPrice = 0;
  for (const event of picked) {
    const outcomes = [];
    for (const m of event.open) {
      const data = await get(`${CLOB}/prices-history?market=${m.token}&startTs=${event.at - 3 * DAY}&endTs=${event.at}&fidelity=60`);
      await sleep(200);
      const p = Number((data?.history ?? []).filter((h) => h.t <= event.at).at(-1)?.p);
      if (!(p >= 0 && p <= 1) || !Number.isFinite(p)) {
        outcomes.length = 0;
        break;
      }
      outcomes.push({ p, yes: m.yes });
    }
    if (outcomes.length < 2) {
      noPrice += 1;
      continue;
    }
    events.push({ id: event.id, close: event.close, outcomes });
    if (events.length % 50 === 0) process.stdout.write(".");
  }
  cache = { looked, picked: picked.length, noPrice, events };
  writeFileSync(cacheFile, JSON.stringify(cache));
  console.log("");
}

const clamp = (x) => Math.min(0.995, Math.max(0.005, x));
const loss = (q, yes) => -Math.log(yes ? clamp(q) : 1 - clamp(q));
const rows = cache.events
  .map((event) => {
    const sum = event.outcomes.reduce((a, o) => a + o.p, 0);
    if (!(sum > 0)) return null;
    const raw = event.outcomes.reduce((a, o) => a + loss(o.p, o.yes), 0);
    const adjusted = event.outcomes.reduce((a, o) => a + loss(o.p / sum, o.yes), 0);
    return { close: event.close, sum, gain: raw - adjusted, outcomes: event.outcomes.length };
  })
  .filter(Boolean)
  .sort((a, b) => a.close - b.close);
const stat = (list) => {
  const n = list.length;
  if (n < 3) return { events: n, gain: 0, se: 0, t: 0 };
  const mean = list.reduce((a, r) => a + r.gain, 0) / n;
  const se = Math.sqrt(list.reduce((a, r) => a + (r.gain - mean) ** 2, 0) / (n - 1) / n);
  return { events: n, gain: mean, se, t: se > 0 ? mean / se : 0 };
};
const half = Math.floor(rows.length / 2);
const first = stat(rows.slice(0, half));
const second = stat(rows.slice(half));
const enough = first.events >= 40 && second.events >= 40;
const day = (t) => new Date(t * 1000).toISOString().slice(0, 10);
const result = {
  generatedAt: new Date().toISOString(),
  registerId: register.id,
  registered: register.registered,
  looked: cache.looked,
  events: rows.length,
  outcomes: rows.reduce((a, r) => a + r.outcomes, 0),
  from: rows.length ? day(rows[0].close) : null,
  to: rows.length ? day(rows.at(-1).close) : null,
  avgSum: rows.length ? rows.reduce((a, r) => a + r.sum, 0) / rows.length : 0,
  near: rows.filter((r) => Math.abs(r.sum - 1) <= 0.03).length,
  first,
  second,
  whole: stat(rows),
  enough,
  pass: enough && first.t >= 2 && second.t >= 2,
};
writeFileSync(here("../src/lib/field-coherence-results.ts"), `// Generated by \`npm run backtest:fields\` (scripts/backtest-field-coherence.mjs). Do not edit by hand.
type Stat = { events: number; gain: number; se: number; t: number };

export const fieldCoherence: { generatedAt: string; registerId: string; registered: string; looked: number; events: number; outcomes: number; from: string | null; to: string | null; avgSum: number; near: number; first: Stat; second: Stat; whole: Stat; enough: boolean; pass: boolean } = ${JSON.stringify(result)};\n`);
const show = (s) => `gain ${s.gain.toFixed(4)} (t ${s.t.toFixed(1)}, ${s.events} events)`;
console.log(`${result.events} one-winner events, ${result.outcomes} outcomes (${result.from} to ${result.to}). Prices added to ${(100 * result.avgSum).toFixed(1)} on average; ${result.near} within 3 of 100.`);
console.log(`1st half: ${show(first)}\n2nd half: ${show(second)}\nwhole: ${show(result.whole)}\n-> ${result.pass ? "PASS" : enough ? "no pass" : "too few"}`);
