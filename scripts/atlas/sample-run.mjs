// Runs every frozen module once on a small sample, end to end up to "eligible price at T", and
// prints counts only. No outcome field is read and no price is joined to a result.
// Build plan step 0 ("run each file once on a sample").
//
// Usage: node scripts/atlas/sample-run.mjs
import { readdirSync } from "node:fs";
import { KALSHI as KDIR, POLY, readRows, ms, nyDate } from "./archive-io.mjs";
import { classifyKalshiSeries, atlasCategory } from "./kalshi-classify.mjs";
import { classify } from "./polymarket-classify.mjs";
import { kalshiAnchor, polymarketAnchor, decidedBeforeT } from "./anchors.mjs";
import { blockTimeLookup } from "./block-times.mjs";
import { horizonsFor, horizonWindow, priceAtT, ineligibleReason, bandOf, clusterKey, polymarketCategory, polyFillPrice, seenInAtlas, POLYMARKET, KALSHI, mdePoints, isoWeek, FEES } from "./cells.mjs";

const bump = (o, k) => { o[k] = (o[k] ?? 0) + 1; };
const byNum = (a, b) => +a.split("_")[1] - +b.split("_")[1];

// ------------------------------------------------------------------ Kalshi
{
  const tfiles = readdirSync(KDIR + "trades/").filter((f) => f.endsWith(".parquet")).sort(byNum);
  const pick = [0.3, 0.5, 0.7, 0.85, 0.95].map((x) => tfiles[Math.floor(tfiles.length * x)]);
  const trades = []; for (const f of pick) for (const r of await readRows(KDIR + "trades/" + f, ["ticker", "count", "yes_price", "created_time"])) trades.push(r);
  const fills = new Map();
  for (const [tk, c, yp, ct] of trades) { const y = Number(yp); if (y <= 0 || y >= 100) continue; if (!fills.has(tk)) fills.set(tk, []); fills.get(tk).push({ t: ms(ct), cents: y, w: Number(c) }); }
  const markets = new Map();
  for (const f of readdirSync(KDIR + "markets/").filter((x) => x.endsWith(".parquet"))) {
    for (const [tk, ev, title, ot, cl, st] of await readRows(KDIR + "markets/" + f, ["ticker", "event_ticker", "title", "open_time", "close_time", "status"]))
      if (fills.has(tk)) markets.set(tk, { ticker: tk, event_ticker: ev, title, open_time: ms(ot), close_time: ms(cl), status: st });
  }
  const S = { tradesFiles: pick, tickers: fills.size, unmapped: 0, excluded: {}, cats: {}, drops: {}, horizonRows: {}, ineligible: {}, eligible: {}, bands: {}, seen: 0, clusters: new Set() };
  for (const [tk, fl] of fills) {
    const m = markets.get(tk); if (!m) { S.unmapped++; continue; }
    const series = String(m.event_ticker).split("-")[0];
    if (KALSHI.excludeSeriesPrefix.test(series)) { bump(S.excluded, "parlay"); continue; }
    if (m.close_time > KALSHI.closeAfterExcluded) { bump(S.excluded, "close after 2025-11-25 22:00Z"); continue; }
    if (KALSHI.excludeStatus.has(m.status)) { bump(S.excluded, "status " + m.status); continue; }
    const cat = atlasCategory(classifyKalshiSeries(series, m.title)); bump(S.cats, cat);
    const a = kalshiAnchor(m);
    if (a.drop) { bump(S.drops, a.drop); continue; }
    const before = fl.filter((f) => f.t <= m.close_time).sort((x, y) => x.t - y.t);
    for (const h of horizonsFor("kalshi", a)) {
      const w = horizonWindow(h, a, "kalshi"); if (!w) continue; bump(S.horizonRows, h);
      const p = priceAtT(before, w.from, w.to);
      const pre = before.filter((f) => f.t < w.T);
      const s = { exchange: "kalshi", horizon: h, T: w.T, closeTime: m.close_time, distinctTx: new Set(before.filter((f) => f.t >= w.from && f.t < w.to).map((f) => f.t)).size,
        windowUsdc: before.filter((f) => f.t >= w.from && f.t < w.to).reduce((x, f) => x + (f.w * f.cents) / 100, 0), windowContracts: p ? p.w : 0,
        lastFillMs: pre.length ? pre[pre.length - 1].t : -Infinity, beforeTUsdc: pre.reduce((x, f) => x + (f.w * f.cents) / 100, 0), beforeTContracts: pre.reduce((x, f) => x + f.w, 0) };
      const why = p ? ineligibleReason(s) : "no fill in window";
      if (why) { bump(S.ineligible, why); continue; }
      bump(S.eligible, h); bump(S.bands, bandOf(p.vwap)); if (seenInAtlas(series, p.vwap)) S.seen++; S.clusters.add(clusterKey(cat, a.anchor));
    }
  }
  S.clusters = S.clusters.size;
  console.log("KALSHI sample", JSON.stringify(S));
}

// ------------------------------------------------------------------ Polymarket
{
  const bt = blockTimeLookup();
  const tfiles = readdirSync(POLY + "trades/").filter((f) => f.endsWith(".parquet")).sort(byNum);
  const picks = [0.4, 0.55, 0.65, 0.72].map((x) => tfiles[Math.floor(tfiles.length * x)]);
  const fills = new Map(); let summary = 0, noTime = 0;
  for (const f of picks) for (const [bn, tx, taker, ma, ta, mAmt, tAmt] of await readRows(POLY + "trades/" + f, ["block_number", "transaction_hash", "taker", "maker_asset_id", "taker_asset_id", "maker_amount", "taker_amount"])) {
    if (POLYMARKET.exchangeContracts.has(String(taker).toLowerCase())) { summary++; continue; }
    const d = polyFillPrice(ma, ta, mAmt, tAmt); if (!d) continue;
    const t = bt(Number(bn)) * 1000; if (!Number.isFinite(t)) { noTime++; continue; }
    if (!fills.has(d.token)) fills.set(d.token, []); fills.get(d.token).push({ t, p: d.p, w: d.tokens, usdc: d.usdc, tx });
  }
  const S = { tradesFiles: picks, summaryRowsDropped: summary, noBlockTime: noTime, tokens: fills.size, unmapped: 0, excluded: {}, cats: {}, drops: {}, horizonRows: {}, ineligible: {}, eligible: {}, bands: {}, decidedAwaiting: 0, clusters: new Set() };
  const tokenOf = new Map();
  for (const f of readdirSync(POLY + "markets/").filter((x) => x.endsWith(".parquet"))) {
    for (const [slug, q, outs, ids, end, cr] of await readRows(POLY + "markets/" + f, ["slug", "question", "outcomes", "clob_token_ids", "end_date", "created_at"])) {
      let tok = []; try { tok = JSON.parse(ids || "[]"); } catch { /* ignored */ }
      for (let k = 0; k < tok.length; k++) if (fills.has(String(tok[k]))) tokenOf.set(String(tok[k]), { k, slug, q, outs, end: ms(end), created: ms(cr) });
    }
  }
  const perMarket = new Map();
  for (const [tok, fl] of fills) {
    const m = tokenOf.get(tok); if (!m) { S.unmapped++; continue; }
    if (!perMarket.has(m.slug)) perMarket.set(m.slug, { m, fills: [] });
    for (const f of fl) perMarket.get(m.slug).fills.push({ t: f.t, cents: 100 * (m.k === 0 ? f.p : 1 - f.p), w: f.w, usdc: f.usdc, tx: f.tx });
  }
  const mdeRows = [];
  for (const { m, fills: fl } of perMarket.values()) {
    let outs = []; try { outs = JSON.parse(m.outs || "[]"); } catch { /* ignored */ }
    if (outs.length !== POLYMARKET.outcomesRequired) { bump(S.excluded, "not 2 outcomes"); continue; }
    if (!Number.isFinite(m.end)) { bump(S.excluded, "null end_date"); continue; }
    const [c0, sub] = classify(m.q, m.slug, outs); const cat = polymarketCategory(c0, sub); bump(S.cats, cat);
    const a = polymarketAnchor({ slug: m.slug, question: m.q, end: m.end, created: m.created, cat: c0, sub });
    if (a.drop) { bump(S.drops, a.drop); continue; }
    if (nyDate(a.anchor) > "2025-12-19") { bump(S.excluded, "anchor after 2025-12-19"); continue; }
    fl.sort((x, y) => x.t - y.t);
    for (const h of horizonsFor("polymarket", a)) {
      const w = horizonWindow(h, a, "polymarket"); if (!w) continue; bump(S.horizonRows, h);
      const inW = fl.filter((f) => f.t >= w.from && f.t < w.to), pre = fl.filter((f) => f.t < w.T);
      const p = priceAtT(fl, w.from, w.to);
      const s = { exchange: "polymarket", horizon: h, T: w.T, distinctTx: new Set(inW.map((f) => f.tx)).size, windowUsdc: inW.reduce((x, f) => x + f.usdc, 0), windowContracts: inW.reduce((x, f) => x + f.w, 0),
        lastFillMs: pre.length ? pre[pre.length - 1].t : -Infinity, beforeTUsdc: pre.reduce((x, f) => x + f.usdc, 0), beforeTContracts: pre.reduce((x, f) => x + f.w, 0) };
      const why = p ? ineligibleReason(s) : "no fill in window";
      if (why) { bump(S.ineligible, why); continue; }
      bump(S.eligible, h); bump(S.bands, bandOf(p.vwap)); S.clusters.add(clusterKey(cat, a.anchor));
      if (decidedBeforeT(a.qDate, w.T)) S.decidedAwaiting++;
      mdeRows.push({ w: 1, p: p.vwap / 100 });
    }
  }
  S.clusters = S.clusters.size;
  console.log("POLYMARKET sample", JSON.stringify(S));
  console.log("cells.mjs spot checks", JSON.stringify({ mdeOfSampleRows: +mdePoints(mdeRows).toFixed(2), isoWeek_2024_12_30: isoWeek("2024-12-30"), isoWeek_2021_01_03: isoWeek("2021-01-03"), kalshiConservativeFeeAt50c: +FEES.kalshiConservative(0.5).toFixed(4), polyConservativeFeeAt50c: +FEES.polymarketConservative(0.5).toFixed(4) }));
}
