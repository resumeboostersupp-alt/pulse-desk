// media7 TEST harvest (register 2026-12-20-media7-scorer-v4). Run once, after rule reader v4 was committed (d3c997a5):
//   node scripts/media7-harvest.mjs OUT.json
// Asks only the deployed site's public /api/sentiment3 (one request every 3 s). Keeps stories its relevance rule calls
// "about" the asset, from media, company and official voices; drops every link in the two DEV files; per asset one
// copy of the same link or the same words; at most 4 per stock and 280 stocks' pairs in all, drawn in a fixed hash
// order (sha256 of "draw-20261220-" + link); every non-stock pair kept. The reader fields the answer carries (stance,
// stanceWhy, cues, analystDir) are NOT written: the labelling file holds only what the labeller may see.
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";

const SITE = "https://pulse-desk-kappa-two.vercel.app";
const root = new URL("../", import.meta.url);
const dev = new Set([
  ...JSON.parse(readFileSync(new URL("data/fixtures/media6-pairs.json", root), "utf8")).pairs.map((p) => p.url),
  ...JSON.parse(readFileSync(new URL("data/fixtures/sentiment3-pairs.json", root), "utf8")).pairs.map((p) => p.url),
]);
const h = (s) => createHash("sha256").update(s).digest("hex");
const { universe } = await import(new URL("src/lib/universe-data.ts", root).href);
// 120 stocks from the 1,500 largest listed, in a fixed hash order (so mid-sized companies are in, not only the largest).
const stocks = universe.markets.slice(0, 1500).map((m) => ({ symbol: m.s, name: m.n })).filter((m) => /^[A-Z]{1,5}$/.test(m.symbol)).sort((a, b) => h(`pick-20261220-${a.symbol}`).localeCompare(h(`pick-20261220-${b.symbol}`))).slice(0, 120);
const others = [
  ...["BTC-USD", "ETH-USD", "SOL-USD", "XRP-USD", "DOGE-USD", "ADA-USD"].map((s) => [s, "crypto"]),
  ...["CL=F", "BZ=F", "GC=F", "SI=F", "PL=F", "HG=F", "NG=F", "ZC=F", "ZW=F", "ZS=F", "KC=F", "CC=F", "SB=F", "CT=F", "LE=F", "HE=F", "ES=F", "NQ=F", "YM=F", "ZN=F", "ZB=F"].map((s) => [s, "futures"]),
  ...["EURUSD=X", "USDJPY=X", "GBPUSD=X", "AUDUSD=X", "USDCNY=X", "DX-Y.NYB"].map((s) => [s, "fx"]),
];
const asks = [...stocks.map((m) => [m.symbol, "equity"]), ...others];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const norm = (t) => String(t).toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
const equity = [];
const rest = [];
const log = [];
for (const [symbol, kind] of asks) {
  await sleep(3000);
  let view = null;
  try {
    const r = await fetch(`${SITE}/api/sentiment3?symbol=${encodeURIComponent(symbol)}&kind=${kind}`, { headers: { "User-Agent": "PulseDesk/1.0" } });
    log.push(`${symbol} ${r.status}`);
    if (r.status === 429 || r.status === 403) { console.error(`stopped: ${r.status}`); break; }
    if (r.ok) view = (await r.json()).view;
  } catch (e) {
    log.push(`${symbol} error`);
  }
  if (!view) continue;
  const seen = new Set();
  const mine = [];
  for (const s of view.media?.all ?? []) {
    if (s.level !== "about" || !["media", "company", "official"].includes(s.voice)) continue;
    if (!s.url || dev.has(s.url)) continue;
    const k = norm(s.title);
    if (seen.has(s.url) || seen.has(k)) continue;
    seen.add(s.url);
    seen.add(k);
    mine.push({ id: h(`${symbol}|${s.url}`).slice(0, 10), asset: symbol, kind, cls: view.cls, name: view.name, title: s.title, outlet: s.outlet, url: s.url, at: s.at, label: null });
  }
  if (kind === "equity") equity.push(...mine.sort((a, b) => h(`draw-20261220-${a.url}`).localeCompare(h(`draw-20261220-${b.url}`))).slice(0, 4));
  else rest.push(...mine);
}
const pickedEquity = equity.sort((a, b) => h(`draw-20261220-${a.url}`).localeCompare(h(`draw-20261220-${b.url}`))).slice(0, 280);
const pairs = [...pickedEquity, ...rest];
writeFileSync(process.argv[2] ?? "media7-pairs.json", JSON.stringify({ harvestedAt: new Date().toISOString(), asked: asks.length, log, pairs }, null, 1));
console.log(`${pairs.length} pairs (${pickedEquity.length} stock, ${rest.length} other) from ${asks.length} asks`);
