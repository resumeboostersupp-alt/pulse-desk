// The history test of the Commodities tab's tightness score, registered as research/register.json entry
// 2026-12-12-shortage-tightness-history before this script existed. Writes src/lib/shortage-results.ts.
//
//   node --experimental-strip-types scripts/backtest-shortages.mjs            (reads the cache; fetches what is missing)
//   PULSE_CACHE=/path/to/data/cache/ ... ; SHORTAGES_OFFLINE=1 never asks a host.
//
// Hosts (all already read by the site, no key; one request at a time, two seconds apart; a 403, 418, 429 or 451 or a
// bot-check page stops the run and is never retried or worked round): query1.finance.yahoo.com (two spark requests,
// ten years of daily closes), publicreporting.cftc.gov (one request, weekly rows from 2013-06), www.eia.gov (six weekly
// history pages). Every answer is kept under <cache>/shortages/ and re-used.
//
// The scales and weights are the site's own, imported from src/lib/shortages.ts, never copied.
// Choices the entry left to the script, fixed here before any outcome was computed:
// - "The Friday's close" is a market's last close on or before the Friday, no more than 4 days before it; else the
//   market is left out that Friday. The trailing year needs 200 closes; the one-month change uses the last close on or
//   before 30 days earlier (none: the price part scores on place alone, as on the page).
// - The positioning percentile is the share of the OTHER weeks in the trailing 156 with a lower net (as the page), and
//   needs 20 weeks.
// - Thirds: k = floor(n / 3) markets each side, sorted by score then id.
// - p values are one-sided normal from the t; the register hash file is <cache>/shortages/register-hash.json.
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { COMMODITIES, chunks, parseSpark, sparkUrl, commodityCotUrl } from "../src/lib/outside/commodities.ts";
import { EIA_LEAF, looksLikeChallenge, parseEiaLeaf, weeklyStat } from "../src/lib/outside/commodity-supply.ts";
import { PART_WEIGHTS, REGISTER_HISTORY, inventoryScore, priceScore } from "../src/lib/shortages.ts";
import { nwT } from "../src/lib/congress-signals.ts";
import { bhAdjust, normCdf } from "../src/lib/multiple-testing.ts";

const ID = REGISTER_HISTORY;
const HORIZONS = [20, 60];
const NW_LAG = { 20: 4, 60: 12 };
const COST = 0.004;
const MIN_FRIDAYS = 200;
const MIN_MARKETS = 9;
const SHUFFLES = 500;
const SEED = 20261212;
const DAY = 86_400_000;
const DAYS_PAGES = {
  crude: "https://www.eia.gov/dnav/pet/hist/LeafHandler.ashx?n=PET&s=W_EPC0_VSD_NUS_DAYS&f=W",
  gasoline: "https://www.eia.gov/dnav/pet/hist/LeafHandler.ashx?n=PET&s=W_EPM0_VSD_NUS_DAYS&f=W",
  distillate: "https://www.eia.gov/dnav/pet/hist/LeafHandler.ashx?n=PET&s=W_EPD0_VSD_NUS_DAYS&f=W",
};
const INV_OF = { CL: "crude", RB: "gasoline", HO: "distillate" };

const at = (p) => fileURLToPath(new URL(p, import.meta.url));
const CACHE = `${process.env.PULSE_CACHE ?? at("../data/cache/")}shortages/`;
const OUT = at("../src/lib/shortage-results.ts");
const OFFLINE = process.env.SHORTAGES_OFFLINE === "1";
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const r4 = (x) => (x == null || !Number.isFinite(x) ? null : Math.round(x * 1e4) / 1e4);
const r2 = (x) => (x == null || !Number.isFinite(x) ? null : Math.round(x * 100) / 100);
const mean = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
const pct = (x) => (x == null ? "–" : `${x >= 0 ? "+" : "−"}${Math.abs(x * 100).toFixed(2)}%`);
const iso = (t) => new Date(t).toISOString().slice(0, 10);

mkdirSync(CACHE, { recursive: true });
let lastAsk = 0;
async function cached(name, url, headers = {}) {
  const file = `${CACHE}${name}`;
  if (existsSync(file)) return readFileSync(file, "utf8");
  if (OFFLINE) throw new Error(`offline and ${name} is not cached`);
  const wait = 2000 - (Date.now() - lastAsk);
  if (wait > 0) await new Promise((r) => setTimeout(r, wait));
  lastAsk = Date.now();
  const res = await fetch(url, { headers: { "User-Agent": "Mozilla/5.0 (compatible; PulseDesk/1.0)", ...headers }, signal: AbortSignal.timeout(60_000) });
  if ([403, 418, 429, 451].includes(res.status)) throw new Error(`${new URL(url).host} refused (${res.status}); stopping, not retrying`);
  if (!res.ok) throw new Error(`${new URL(url).host} answered ${res.status} for ${name}`);
  const text = await res.text();
  if (looksLikeChallenge(text)) throw new Error(`${new URL(url).host} answered with a bot-check page; stopping`);
  writeFileSync(file, text);
  log("read", name, `${Math.round(text.length / 1024)} KB`);
  return text;
}

// ------------------------------------------------------------------ the register entry

const register = JSON.parse(readFileSync(at("../research/register.json"), "utf8"));
const entry = register.entries.find((e) => e.id === ID);
if (!entry) throw new Error(`${ID} is not in the register: register first`);
const hash = createHash("sha256").update(JSON.stringify(entry)).digest("hex").slice(0, 16);
const hashFile = `${CACHE}register-hash.json`;
if (existsSync(hashFile)) {
  const was = JSON.parse(readFileSync(hashFile, "utf8")).hash;
  if (was !== hash) throw new Error(`the register entry changed since the first run (${was} -> ${hash}); a change is a new entry`);
} else writeFileSync(hashFile, JSON.stringify({ id: ID, hash, at: new Date().toISOString() }));

// ------------------------------------------------------------------ data

log("reading prices, positions and inventories");
const closes = new Map();
const parts = chunks(COMMODITIES.map((c) => c.yahoo));
for (let i = 0; i < parts.length; i++) {
  const json = JSON.parse(await cached(`spark-10y-${i}.json`, sparkUrl(parts[i], "10y", "1d")));
  for (const [k, v] of parseSpark(json)) closes.set(k, v.filter((b) => Number.isFinite(b.c) && b.c > 0).sort((a, b) => a.t - b.t));
}
const cotUrl = commodityCotUrl("2013-06-01").replace(/%24limit=\d+|\$limit=\d+/, "$limit=50000");
const cotRows = JSON.parse(await cached("cftc-disagg-2013.json", cotUrl, { Accept: "application/json" }));
if (!Array.isArray(cotRows) || cotRows.length >= 50000) throw new Error(`CFTC answer has ${Array.isArray(cotRows) ? cotRows.length : "no"} rows: the limit was reached or the answer is not a list`);
const cot = new Map();
for (const r of cotRows) {
  const code = String(r.cftc_contract_market_code ?? "").trim();
  const date = String(r.report_date_as_yyyy_mm_dd ?? "").slice(0, 10);
  const l = Number(r.m_money_positions_long_all);
  const s = Number(r.m_money_positions_short_all);
  if (!code || !/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(l) || !Number.isFinite(s)) continue;
  const list = cot.get(code) ?? [];
  if (!list.some((w) => w.date === date)) list.push({ date, t: Date.parse(`${date}T00:00:00Z`), mm: l - s });
  cot.set(code, list);
}
for (const list of cot.values()) list.sort((a, b) => a.t - b.t);
const inv = {};
const days = {};
for (const id of ["crude", "gasoline", "distillate"]) {
  inv[id] = parseEiaLeaf(await cached(`eia-stock-${id}.html`, EIA_LEAF[id].page)) ?? [];
  days[id] = parseEiaLeaf(await cached(`eia-days-${id}.html`, DAYS_PAGES[id])) ?? [];
  if (inv[id].length < 500 || days[id].length < 500) throw new Error(`EIA ${id}: ${inv[id].length} stock weeks and ${days[id].length} days-of-supply weeks parsed; expected thousands`);
}

// ------------------------------------------------------------------ scores by Friday

const upTo = (bars, t) => {
  // index of the last bar with bar.t <= t, or -1
  let lo = 0;
  let hi = bars.length - 1;
  let ans = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (bars[mid].t <= t) {
      ans = mid;
      lo = mid + 1;
    } else hi = mid - 1;
  }
  return ans;
};
const invPct = (pts, cutoff, percentSeries) => {
  const known = pts.filter((p) => Date.parse(`${p.date}T00:00:00Z`) <= cutoff);
  if (known.length < 300) return null;
  const s = weeklyStat(known.slice(-320), percentSeries);
  if (!s || s.avg5 == null || !(s.avg5 > 0) || cutoff - Date.parse(`${s.date}T00:00:00Z`) > 16 * DAY) return null;
  return (s.value / s.avg5 - 1) * 100;
};

const allT = [...closes.values()].flatMap((b) => [b[0]?.t, b[b.length - 1]?.t]).filter(Number.isFinite);
const firstT = Math.min(...allT);
const lastT = Math.max(...allT);
let f = firstT + 366 * DAY;
f = Date.parse(`${iso(f)}T23:59:59Z`);
while (new Date(f).getUTCDay() !== 5) f += DAY;
const rows = []; // { friday, id, group, score, parts: {inventories, price, positioning}, r: {20, 60} }
const left = { noClose: 0, shortYear: 0, onePart: 0 };
const fridays = [];
for (; f <= lastT; f += 7 * DAY) {
  const day = iso(f);
  let scored = 0;
  for (const def of COMMODITIES) {
    const bars = closes.get(def.yahoo) ?? [];
    const i = upTo(bars, f);
    if (i < 0 || f - bars[i].t > 4 * DAY) {
      left.noClose++;
      continue;
    }
    const p = {};
    const yearFrom = upTo(bars, f - 365 * DAY) + 1;
    const year = bars.slice(yearFrom, i + 1);
    if (year.length >= 200) {
      const lo = Math.min(...year.map((b) => b.c));
      const hi = Math.max(...year.map((b) => b.c));
      const j = upTo(bars, f - 30 * DAY);
      const m1 = j >= 0 && f - 30 * DAY - bars[j].t <= 6 * DAY ? bars[i].c / bars[j].c - 1 : null;
      if (hi > lo) p.price = priceScore((bars[i].c - lo) / (hi - lo), m1);
    } else left.shortYear++;
    const weeks = def.cftc ? (cot.get(def.cftc) ?? []) : [];
    const known = weeks.filter((w) => w.t <= f - 10 * DAY).slice(-156);
    if (known.length >= 20) {
      const a = known[known.length - 1];
      p.positioning = (known.filter((w) => w.mm < a.mm).length / (known.length - 1)) * 100;
    }
    const key = INV_OF[def.id];
    if (key) {
      const a = invPct(inv[key], f - 7 * DAY, false);
      const b = invPct(days[key], f - 7 * DAY, true);
      if (a != null) p.inventories = mean([inventoryScore(a), ...(b != null ? [inventoryScore(b)] : [])]);
    }
    const ids = Object.keys(p);
    if (ids.length < 2) {
      left.onePart++;
      continue;
    }
    const w = ids.reduce((s, k) => s + PART_WEIGHTS[k], 0);
    const score = ids.reduce((s, k) => s + PART_WEIGHTS[k] * p[k], 0) / w;
    const r = {};
    for (const h of HORIZONS) r[h] = i + h < bars.length ? bars[i + h].c / bars[i].c - 1 : null;
    rows.push({ friday: day, id: def.id, group: def.group, score, parts: p, r });
    scored++;
  }
  fridays.push({ day, scored });
}
log(`${fridays.length} Fridays from ${fridays[0]?.day} to ${fridays[fridays.length - 1]?.day}; ${rows.length} scored market-dates`);

// ------------------------------------------------------------------ the test

const byFriday = new Map();
for (const r of rows) byFriday.set(r.friday, [...(byFriday.get(r.friday) ?? []), r]);

/** Weekly spreads for one horizon from a (possibly shuffled) score per row. */
function spreads(h, scoreOf) {
  const dir = [];
  const size = [];
  const used = [];
  for (const [day, list0] of byFriday) {
    const list = list0.filter((r) => r.r[h] != null);
    if (list.length < MIN_MARKETS) continue;
    const sorted = [...list].sort((a, b) => scoreOf(b) - scoreOf(a) || a.id.localeCompare(b.id));
    const k = Math.floor(sorted.length / 3);
    const hi = sorted.slice(0, k);
    const lo = sorted.slice(-k);
    dir.push(mean(hi.map((r) => r.r[h])) - mean(lo.map((r) => r.r[h])) - COST);
    size.push(mean(hi.map((r) => Math.abs(r.r[h]))) - mean(lo.map((r) => Math.abs(r.r[h]))));
    used.push({ day, hi: hi.map((r) => r.id), lo: lo.map((r) => r.id), n: list.length });
  }
  return { dir, size, used };
}
const halves = (xs) => {
  const mid = Math.floor(xs.length / 2);
  return [mean(xs.slice(0, mid)), mean(xs.slice(mid))];
};

// Seeded shuffles (mulberry32).
let seed = SEED >>> 0;
const rand = () => {
  seed = (seed + 0x6d2b79f5) >>> 0;
  let t = seed;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const placeboT = { "direction-20": [], "direction-60": [], "size-20": [], "size-60": [] };
for (let s = 0; s < SHUFFLES; s++) {
  const fake = new Map();
  for (const list of byFriday.values()) {
    const scores = list.map((r) => r.score);
    for (let i = scores.length - 1; i > 0; i--) {
      const j = Math.floor(rand() * (i + 1));
      [scores[i], scores[j]] = [scores[j], scores[i]];
    }
    list.forEach((r, i) => fake.set(r, scores[i]));
  }
  for (const h of HORIZONS) {
    const sp = spreads(h, (r) => fake.get(r));
    placeboT[`direction-${h}`].push(nwT(sp.dir, NW_LAG[h]) ?? 0);
    placeboT[`size-${h}`].push(nwT(sp.size, NW_LAG[h]) ?? 0);
  }
}
const q95 = (xs) => [...xs].sort((a, b) => a - b)[Math.floor(0.95 * (xs.length - 1))];

const units = [];
const usedBy = {};
for (const h of HORIZONS) {
  const sp = spreads(h, (r) => r.score);
  usedBy[h] = sp.used;
  for (const [measure, xs] of [["direction", sp.dir], ["size", sp.size]]) {
    const t = nwT(xs, NW_LAG[h]);
    const [h1, h2] = halves(xs);
    const p95 = q95(placeboT[`${measure}-${h}`]);
    const m = mean(xs);
    const few = xs.length < MIN_FRIDAYS;
    const ok = !few && m > 0 && t != null && t >= 2 && h1 > 0 && h2 > 0 && t > p95;
    units.push({
      label: `${measure === "direction" ? "which way" : "how far"}, ${h} sessions`,
      measure, horizon: h, ok, verdict: few ? "TOO FEW TO TELL" : ok ? "PASSED" : "NO EDGE",
      fridays: xs.length, mean: r4(m), t: r2(t), firstHalf: r4(h1), secondHalf: r4(h2), placebo95: r2(p95), p: t == null ? null : r4(1 - normCdf(t)),
    });
  }
}
const adj = bhAdjust(units.map((u) => u.p));
units.forEach((u, i) => (u.pAdjusted = r4(adj[i])));

// ------------------------------------------------------------------ must also report

const groupSpreads = {};
for (const h of HORIZONS) {
  const acc = {};
  for (const u of usedBy[h]) {
    const list = byFriday.get(u.day);
    for (const g of new Set(list.map((r) => r.group))) {
      const hi = list.filter((r) => r.group === g && u.hi.includes(r.id) && r.r[h] != null).map((r) => r.r[h]);
      const lo = list.filter((r) => r.group === g && u.lo.includes(r.id) && r.r[h] != null).map((r) => r.r[h]);
      if (hi.length && lo.length) (acc[g] ??= []).push(mean(hi) - mean(lo));
    }
  }
  groupSpreads[h] = Object.fromEntries(Object.entries(acc).map(([g, xs]) => [g, { fridays: xs.length, meanSpreadBeforeCosts: r4(mean(xs)) }]));
}
const energyOwn = {};
for (const id of Object.keys(INV_OF)) {
  const mine = rows.filter((r) => r.id === id && r.parts.inventories != null).sort((a, b) => a.parts.inventories - b.parts.inventories);
  const k = Math.floor(mine.length / 3);
  energyOwn[id] = { weeks: mine.length, note: "top third of its own weeks by inventory score against the bottom third; the thirds use the whole sample, so this is a description, not a test" };
  for (const h of HORIZONS) {
    const lo = mine.slice(0, k).filter((r) => r.r[h] != null);
    const hi = mine.slice(-k).filter((r) => r.r[h] != null);
    energyOwn[id][`return${h}`] = { tight: r4(mean(hi.map((r) => r.r[h]))), loose: r4(mean(lo.map((r) => r.r[h]))) };
    energyOwn[id][`absReturn${h}`] = { tight: r4(mean(hi.map((r) => Math.abs(r.r[h])))), loose: r4(mean(lo.map((r) => Math.abs(r.r[h])))) };
  }
}
let kept = 0;
let seen = 0;
for (let i = 1; i < usedBy[20].length; i++) {
  const prev = new Set(usedBy[20][i - 1].hi);
  for (const id of usedBy[20][i].hi) {
    seen++;
    if (prev.has(id)) kept++;
  }
}
const share = (k) => r4(rows.filter((r) => r.parts[k] != null).length / rows.length);

// ------------------------------------------------------------------ verdict and file

const dirUnits = units.filter((u) => u.measure === "direction");
const sizeUnits = units.filter((u) => u.measure === "size");
const anyFewOnly = units.every((u) => u.verdict === "TOO FEW TO TELL");
const verdict = dirUnits.every((u) => u.ok) ? "passed" : units.some((u) => u.ok) ? "passed in part" : "did not pass";
const d20 = units.find((u) => u.measure === "direction" && u.horizon === 20);
const d60 = units.find((u) => u.measure === "direction" && u.horizon === 60);
const s20 = units.find((u) => u.measure === "size" && u.horizon === 20);
const s60 = units.find((u) => u.measure === "size" && u.horizon === 60);
const lead = anyFewOnly ? "Too few weeks to tell" : verdict === "passed" ? "Passed" : verdict === "passed in part" ? "Passed in part" : "No edge";
const headline = `${lead}: on ${d20.fridays} Fridays (${fridays[0].day} to ${usedBy[20][usedBy[20].length - 1]?.day}), the third of commodities with the highest tightness score (inventories, price and positioning only) moved ${pct(d20.mean)} against the lowest third over the next 20 sessions after 0.4% costs (t ${d20.t}) and ${pct(d60.mean)} over 60 (t ${d60.t}); their moves were ${pct(s20.mean)} ${s20.mean >= 0 ? "larger" : "smaller"} in size over 20 sessions (t ${s20.t}) and ${pct(s60.mean)} over 60 (t ${s60.t}). ${units.filter((u) => u.ok).length} of 4 parts passed. The curve, stocks-to-use, headline and weather parts have no history and are not in this test.`;

const out = {
  registerId: ID,
  status: "scored",
  verdict,
  headline,
  firm: { direction: dirUnits.every((u) => u.ok), size: sizeUnits.some((u) => u.ok) },
  scoredAt: new Date().toISOString().slice(0, 10),
  registerHash: hash,
  cost: COST,
  shuffles: SHUFFLES,
  weights: { inventories: PART_WEIGHTS.inventories, price: PART_WEIGHTS.price, positioning: PART_WEIGHTS.positioning },
  counts: {
    fridays: fridays.length,
    from: fridays[0].day,
    to: fridays[fridays.length - 1].day,
    marketDates: rows.length,
    leftOut: left,
    meanScore: r2(mean(rows.map((r) => r.score))),
    shareWithInventories: share("inventories"),
    shareWithPrice: share("price"),
    shareWithPositioning: share("positioning"),
    highMembersKeptWeekToWeek: seen ? r4(kept / seen) : null,
  },
  parts: units,
  groups: groupSpreads,
  energyOwn,
  rollNote: "Yahoo's continuous front-month series is not adjusted at the roll: a backwardated market steps down at expiry, so these price changes understate what holding a tight market's future returned. The bias runs against the claim.",
};
const body = `// Generated by scripts/backtest-shortages.mjs for register entry ${ID}. Do not edit by hand.\n// ${headline}\nexport const shortageResults = ${JSON.stringify(out, null, 1)} as const;\n`;
writeFileSync(OUT, body);
log(headline);
for (const u of units) log(u.label, u.verdict, `mean ${pct(u.mean)} t ${u.t} halves ${pct(u.firstHalf)} / ${pct(u.secondHalf)} placebo95 ${u.placebo95} n ${u.fridays}`);
log("wrote", OUT);
