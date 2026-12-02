// Registered test: 2026-12-02-gas-weekly-3day (research/register.json), arm 1 COUNT ONLY.
//
//   node scripts/count-gas-weekly-arm1.mjs
//
// Counts KXAAAGASW events in the Becker archive on disk (data/cache/becker/data/kalshi/, read only) that have a
// fill 60-84 hours before close and whose priced rungs sum to at least 0.80. It reads NO outcome or settlement
// field: from the markets files only ticker, event_ticker, title, yes_sub_title, close_time and volume are read
// (never result, last_price, bids or asks, which can carry the outcome after close). From the trades files only
// ticker, yes_price and created_time. No score is computed. Writes research/frozen/gas-weekly-arm1-count.json.
//
// "Priced rung" (fixed here before any trade is read): for each market (rung) of the event, the LAST fill whose
// time is 60-84 hours before the event's close; its yes price in dollars is the rung's price. An event counts when
// at least one rung has such a fill and the prices of the rungs that have one sum to at least 0.80.
//
// Exclusion: the series read by 2026-12-02-kalshi-longshot-fills are those its script picks by title (weather =
// "high temp", crypto = a coin name then "price", economic = a scheduled release or rate decision). The same rule is
// applied to KXAAAGASW's own titles below; if it would pick KXAAAGASW, KXAAAGASW is excluded and the count is 0.
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { asyncBufferFromFile, parquetReadObjects } from "hyparquet";
import { compressors } from "hyparquet-compressors";

const here = (p) => fileURLToPath(new URL(p, import.meta.url));
const ROOT = here("../data/cache/becker/data/kalshi/");
const OUT = here("../research/frozen/gas-weekly-arm1-count.json");
const SERIES = "KXAAAGASW";
const LO_H = 60, HI_H = 84, MIN_SUM = 0.8, NEED = 30;

// The longshot entry's own series rule (copied from scripts/backtest-kalshi-fills.mjs, not edited there).
const WEATHER = /high temp/i;
const CRYPTO = /^\s*(Bitcoin|Ethereum|Ripple|Dogecoin|Shiba Inu|Solana|Litecoin|Cardano|XRP)\b[^?]*?\bprice\b/i;
const ECON = /(\bCPI\b|inflation|\bPCE\b|unemployment rate|jobs be added|real GDP|GDP growth|jobless claims|federal funds rate|Federal Reserve (hike|cut)|Fixed Rate Mortgage rate be above|ISM Manufacturing|Bank of Canada|Bank of England|European Central Bank|HICP)/i;
const ECON_NOT = /(how high|how low|\breach\b|\bbefore\b|\bby (jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)|\d+ times|maximum)/i;
const longshotPicks = (t) => WEATHER.test(t) || CRYPTO.test(t) || (ECON.test(t) && !ECON_NOT.test(t));

const ms = (v) => (v instanceof Date ? v.getTime() : typeof v === "bigint" ? Number(v / 1000000n) : Number(v));
const iso = (t) => new Date(t).toISOString();

// ---- markets pass (no outcome columns) ----
const mDir = `${ROOT}markets/`;
const mFiles = readdirSync(mDir).filter((f) => f.endsWith(".parquet")).sort();
const markets = new Map(); // ticker -> {event, close, title, sub, volume}
for (const f of mFiles) {
  const rows = await parquetReadObjects({ file: await asyncBufferFromFile(`${mDir}${f}`), compressors, columns: ["ticker", "event_ticker", "title", "yes_sub_title", "close_time", "volume"] });
  for (const r of rows) {
    if (typeof r.event_ticker !== "string" || !r.event_ticker.startsWith(`${SERIES}-`)) continue;
    markets.set(r.ticker, { event: r.event_ticker, close: ms(r.close_time), title: r.title ?? "", sub: r.yes_sub_title ?? "", volume: Number(r.volume ?? 0) });
  }
}
const events = new Map();
for (const [t, m] of markets) {
  const e = events.get(m.event) ?? { rungs: [], closes: new Set(), volume: 0 };
  e.rungs.push(t);
  e.closes.add(m.close);
  e.volume += m.volume;
  events.set(m.event, e);
}
const titles = [...new Set([...markets.values()].map((m) => m.title))];
const excluded = titles.some(longshotPicks);
const closes = [...markets.values()].map((m) => m.close).filter(Number.isFinite);
const nyClock = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", weekday: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
const clockCounts = {};
for (const e of events.values()) for (const c of e.closes) { const k = nyClock.format(new Date(c)); clockCounts[k] = (clockCounts[k] ?? 0) + 1; }
console.log(`${SERIES}: ${markets.size} markets in ${events.size} events (markets files: ${mFiles.length}). Closes ${closes.length ? `${iso(Math.min(...closes))} to ${iso(Math.max(...closes))}` : "none"}.`);
console.log(`Close clocks (New York): ${JSON.stringify(clockCounts)}`);
console.log(`Events with volume > 0 (lifetime volume, not an outcome): ${[...events.values()].filter((e) => e.volume > 0).length}`);
console.log(`Sample titles: ${titles.slice(0, 3).map((t) => JSON.stringify(t)).join(" | ")}`);
console.log(`Excluded by the longshot entry's series rule: ${excluded ? "YES" : "no"}`);

// ---- trades pass ----
const tDir = `${ROOT}trades/`;
const out = {
  entry: "2026-12-02-gas-weekly-3day",
  arm: 1,
  countedAt: new Date().toISOString(),
  readColumns: { markets: ["ticker", "event_ticker", "title", "yes_sub_title", "close_time", "volume"], trades: ["ticker", "yes_price", "created_time"] },
  outcomeFieldsRead: false,
  series: SERIES,
  marketsInArchive: markets.size,
  eventsInArchive: events.size,
  eventsWithVolume: [...events.values()].filter((e) => e.volume > 0).length,
  closeClocksNewYork: clockCounts,
  excludedByLongshotEntry: excluded,
  window: `last fill per rung ${LO_H}-${HI_H} hours before the event's close`,
  minRungSum: MIN_SUM,
  tradesOnDisk: existsSync(tDir),
  count: null,
  decision: null,
};
if (excluded) {
  out.count = 0;
  out.decision = "KXAAAGASW is a series the longshot entry reads, so arm 1 has no events.";
} else if (!existsSync(tDir)) {
  out.decision = `NOT COUNTABLE: ${tDir} is not on disk (only the markets files are unpacked), so no fill time can be read. The markets pass above is an upper bound on events, not a count of eligible ones.`;
} else {
  const want = new Set(markets.keys());
  const last = new Map(); // ticker -> {t, p}
  const tFiles = readdirSync(tDir).filter((f) => f.endsWith(".parquet")).sort();
  for (const f of tFiles) {
    const rows = await parquetReadObjects({ file: await asyncBufferFromFile(`${tDir}${f}`), compressors, columns: ["ticker", "yes_price", "created_time"] });
    for (const r of rows) {
      if (!want.has(r.ticker)) continue;
      const m = markets.get(r.ticker);
      const t = ms(r.created_time);
      const lead = (m.close - t) / 3600_000;
      if (lead < LO_H || lead > HI_H) continue;
      const prev = last.get(r.ticker);
      if (!prev || t > prev.t) last.set(r.ticker, { t, p: Number(r.yes_price) / 100 });
    }
  }
  let withFill = 0, count = 0;
  for (const e of events.values()) {
    const ps = e.rungs.map((t) => last.get(t)?.p).filter((p) => p != null);
    if (!ps.length) continue;
    withFill++;
    if (ps.reduce((a, b) => a + b, 0) >= MIN_SUM) count++;
  }
  out.eventsWithFillInWindow = withFill;
  out.count = count;
  out.decision = count >= NEED ? `${count} >= ${NEED}: arm 1 is ready to run (not run here).` : `${count} < ${NEED}: arm 1 is not run.`;
}
console.log(`\nDecision: ${out.decision}`);
mkdirSync(here("../research/frozen/"), { recursive: true });
// Keep the first countedAt when a re-run reproduces the same count, so the file keeps the time the crowd prices were
// first read (reviewer fix: a re-run used to overwrite it).
if (existsSync(OUT)) {
  const prev = JSON.parse(readFileSync(OUT, "utf8"));
  const strip = (o) => JSON.stringify({ ...o, countedAt: null });
  if (strip(prev) === strip(out)) out.countedAt = prev.countedAt;
}
writeFileSync(OUT,`${JSON.stringify(out, null, 1)}\n`);
console.log(`Wrote ${OUT}`);
