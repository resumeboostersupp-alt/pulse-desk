// STAGE A of the archive tests registered 2026-12-02 (research/register.json:
// 2026-12-02-archive-calibration-atlas, -discover-confirm, -same-question), following the build
// plan in research/archive-tests-2026-12-02.md step 2. It uses the frozen rules in scripts/atlas/
// exactly as they are (imported, never edited).
//
// NO RESULT IS READ while the snapshot is built. Inputs are titles, tickers, slugs, questions,
// outcome labels, schedule fields, statuses, volumes (only to build the Kalshi ticker map, as the
// plan says) and trade prices and sizes. Every archive read before the snapshot is hashed goes
// through scripts/atlas/archive-io.mjs, which refuses result columns by name. The snapshot never
// holds a Kalshi close_time (an early close tells the outcome) or any resolution field.
//
// After the snapshot files are written and hashed, the Polymarket INTEGRITY GATE runs, exactly as
// the plan defines it (F11 and cells.mjs INTEGRITY): resolved markets with at least 5 fills in the
// 48 h before their last fill; the VWAP of the last 10 fills on the outcome labelled winner. That
// step is the only one that reads a resolution field (Polymarket `closed` and `outcome_prices`),
// it runs only after the hashes are written, and it writes only the gate's aggregate shares.
//
// Output, under data/cache/atlas/:
//   kalshi-snapshot.tsv, polymarket-snapshot.tsv   one row per eligible market x horizon
//   matched-questions.tsv                         entry 3 pairs (games, Fed), both prices at the same T
//   matched-leadlag.json                          entry 3: 5-minute VWAPs in the 6 h before T (G)
//   drop-counts.json                              every drop, by exchange, category and step
//   median-dates.json                             the entry-2 split date per exchange x category
//   power-table.tsv                               entry 2 power gate (MDE from prices and weights only)
//   snapshot-manifest.json                        sha256 and row count of each file above
//   integrity-gate.json                           the gate's shares (written after the manifest)
// Caches (resumable): kalshi-rows.tmp.tsv + kalshi-pass.json, polymarket-state.bin/.json,
// polymarket-rows.tmp.tsv + polymarket-pass.json.
//
// Usage:
//   node --max-old-space-size=4096 scripts/atlas-snapshot.mjs            # run (or resume) to the end
//   node scripts/atlas-snapshot.mjs --time-sample 400                    # time the Polymarket pass on 400 files, then stop
import { readdirSync, existsSync, readFileSync, writeFileSync, renameSync, openSync, writeSync, closeSync, createReadStream, mkdirSync, statSync } from "node:fs";
import { createHash } from "node:crypto";
import { createInterface } from "node:readline";
import { asyncBufferFromFile, parquetReadObjects } from "hyparquet";
import { compressors } from "hyparquet-compressors";
import { REPO, KALSHI as KDIR, POLY, readRows, ms, nyDate, addDays, DAY, HOUR, MIN } from "./atlas/archive-io.mjs";
import { classifyKalshiSeries, atlasCategory, SCHEDULED_CATS } from "./atlas/kalshi-classify.mjs";
import { classify } from "./atlas/polymarket-classify.mjs";
import { kalshiAnchor, polymarketAnchor, kalshiSeriesTable, kalshiGameKey, parsePolyGameSlug, parseTickerDate, teamAliases, decidedBeforeT, POLY_LEAGUE_OF } from "./atlas/anchors.mjs";
import { blockTimeLookup, sha256File, TABLE_PATH } from "./atlas/block-times.mjs";
import {
  KALSHI, POLYMARKET, polymarketAnchorInRange, polymarketCategory, horizonsFor, horizonWindow, WINDOW, priceAtT, ineligibleReason,
  polyFillPrice, bandOf, clusterKey, seenInAtlas, excludedFromDiscover, inElectionWindow, medianDate, mdePoints, POWER, FEES,
  TAKER, INTEGRITY, SAME_QUESTION, ELIGIBILITY,
} from "./atlas/cells.mjs";

const OUT = REPO + "data/cache/atlas/";
mkdirSync(OUT, { recursive: true });
const t0 = Date.now();
const log = (...a) => console.error(`[${((Date.now() - t0) / 1000).toFixed(0)}s]`, ...a);
const byNum = (a, b) => +a.split("_")[1] - +b.split("_")[1];
const bump = (o, k, n = 1) => { o[k] = (o[k] ?? 0) + n; };
const argv = process.argv.slice(2);
const TIME_SAMPLE = argv.includes("--time-sample") ? +argv[argv.indexOf("--time-sample") + 1] || 400 : 0;

// ------------------------------------------------------------------ frozen-file check
// The run refuses to start if any frozen file differs from the sha256 in the register.
{
  const reg = JSON.parse(readFileSync(REPO + "research/register.json", "utf8"));
  const e = reg.entries.find((x) => x.id === "2026-12-02-archive-calibration-atlas");
  const bad = [];
  for (const [p, h] of Object.entries(e.frozenFiles.files)) if (sha256File(REPO + p) !== h) bad.push(p);
  if (bad.length) { console.error("frozen files differ from the register:", bad); process.exit(3); }
  log("frozen files match the register:", Object.keys(e.frozenFiles.files).length);
}

// ------------------------------------------------------------------ horizons and slots
// Standard horizons (cells.mjs HORIZONS) plus entry-3 pair horizons, whose T is fixed by the pair
// so that both exchanges are priced at the same moment. A pair horizon uses the window and the
// freshness rule of the horizon it copies (pG = G, p1d = 1d, p7d = 7d, p30d = 30d).
const HS = ["1d", "7d", "30d", "G", "S", "pG", "p1d", "p7d", "p30d"];
const H_IDX = Object.fromEntries(HS.map((h, i) => [h, i]));
const AGE_KEY = { "1d": "1d", "7d": "7d", "30d": "30d", G: "G", S: "S", pG: "G", p1d: "1d", p7d: "7d", p30d: "30d" };
const PAIR_WIN = { pG: WINDOW.G, p1d: WINDOW["1d"], p7d: WINDOW["7d"], p30d: WINDOW["30d"] };
const LL = SAME_QUESTION.leadLag; const LL_B = Math.round((LL.hoursBeforeT * HOUR) / LL.bucket); // 72 buckets

/** Growable slot table: market index, horizon, T, window start, pair index, lead-lag index. */
function slotTable(cap) {
  const S = { n: 0, market: new Int32Array(cap), h: new Uint8Array(cap), T: new Float64Array(cap), from: new Float64Array(cap), pair: new Int32Array(cap), ll: new Int32Array(cap) };
  S.add = (m, h, T, from, pair = -1, ll = -1) => {
    if (S.n === S.market.length) for (const k of ["market", "h", "T", "from", "pair", "ll"]) { const a = new S[k].constructor(S[k].length * 2); a.set(S[k]); S[k] = a; }
    const i = S.n++; S.market[i] = m; S.h[i] = H_IDX[h]; S.T[i] = T; S.from[i] = from; S.pair[i] = pair; S.ll[i] = ll; return i;
  };
  return S;
}

// ------------------------------------------------------------------ drop counts
const DROPS = { kalshi: {}, polymarket: {} };
const dc = (ex, cat) => (DROPS[ex][cat] ??= { markets: 0, excluded: {}, noAnchor: {}, anchored: 0, rules: {}, questionDateUsed: 0, noTrades: 0, slots: {}, eligible: {}, decidedAwaitingSettlement: 0 });
const slotDrop = (ex, cat, h, why) => { const c = dc(ex, cat); bump((c.slots[h] ??= {}), why); };
const slotOk = (ex, cat, h) => bump(dc(ex, cat).eligible, h);

// ==================================================================================== KALSHI META
log("kalshi: counting trade tickers (ticker map check, F16)");
const kTradeFiles = readdirSync(KDIR + "trades/").filter((f) => f.endsWith(".parquet")).sort(byNum);
const kTradeCount = new Map();
for (const f of kTradeFiles) for (const [tk] of await readRows(KDIR + "trades/" + f, ["ticker"])) kTradeCount.set(tk, (kTradeCount.get(tk) ?? 0) + 1);
let kTotalTrades = 0; for (const v of kTradeCount.values()) kTotalTrades += v;

const kMarketFiles = readdirSync(KDIR + "markets/").filter((f) => f.endsWith(".parquet")).sort();
const volPos = new Set(); const allTickers = new Set();
for (const f of kMarketFiles) for (const [tk, v] of await readRows(KDIR + "markets/" + f, ["ticker", "volume"])) { allTickers.add(tk); if (Number(v) > 0) volPos.add(tk); }
let unmappedVol = 0; for (const [tk, n] of kTradeCount) if (!volPos.has(tk)) unmappedVol += n;
const KMAP = { builtFrom: "markets with volume > 0", marketsInMap: volPos.size, trades: kTotalTrades, tradeTickers: kTradeCount.size, unmappedTrades: unmappedVol };
let kMapSet = volPos;
if (unmappedVol > 0) {
  // F16: rebuild the map from the tickers seen in trades.
  kMapSet = new Set([...kTradeCount.keys()].filter((tk) => allTickers.has(tk)));
  let un2 = 0; for (const [tk, n] of kTradeCount) if (!kMapSet.has(tk)) un2 += n;
  Object.assign(KMAP, { rebuilt: true, builtFrom: "tickers seen in trades", marketsInMap: kMapSet.size, unmappedTradesAfterRebuild: un2 });
}
allTickers.clear();
log("kalshi map", JSON.stringify(KMAP));

const kSeries = kalshiSeriesTable();
const kCatCache = new Map();
const K = { ticker: [], event: [], series: [], cat: [], close: [], ysub: [], ok: [], anchor: [], rule: [] };
const kIdx = new Map();
const kSlots = slotTable(1 << 21);
const kSlotStart = [], kSlotCount = [];
let kSchedAnchored = 0, kSchedDiffers = 0;
const kGameMarkets = []; // for entry 3
const kFedMarkets = [];
for (const f of kMarketFiles) {
  for (const [tk, ev, title, ysub, ot, cl, st] of await readRows(KDIR + "markets/" + f, ["ticker", "event_ticker", "title", "yes_sub_title", "open_time", "close_time", "status"])) {
    if (!kMapSet.has(tk)) continue;
    const series = String(ev ?? "").split("-")[0];
    let cat = kCatCache.get(series);
    if (cat === undefined) { cat = atlasCategory(classifyKalshiSeries(series, kSeries[series]?.title0 ?? title)); kCatCache.set(series, cat); }
    const C = dc("kalshi", cat); C.markets++;
    const i = K.ticker.length; kIdx.set(tk, i);
    const close = ms(cl);
    K.ticker.push(tk); K.event.push(ev); K.series.push(series); K.cat.push(cat); K.close.push(close); K.ysub.push(ysub ?? "");
    K.ok.push(0); K.anchor.push(NaN); K.rule.push(""); kSlotStart.push(kSlots.n); kSlotCount.push(0);
    if (KALSHI.excludeSeriesPrefix.test(series)) { bump(C.excluded, "parlay (KXMVE)"); continue; }
    if (close > KALSHI.closeAfterExcluded) { bump(C.excluded, "close_time after 2025-11-25 22:00Z"); continue; }
    if (KALSHI.excludeStatus.has(st)) { bump(C.excluded, `status ${st}`); continue; }
    const a = kalshiAnchor({ ticker: tk, event_ticker: ev, title, open_time: ms(ot), close_time: close });
    if (a.drop) { bump(C.noAnchor, a.drop); continue; }
    C.anchored++; bump(C.rules, a.rule);
    if (SCHEDULED_CATS.has(a.cat)) { kSchedAnchored++; if (a.anchor !== close) kSchedDiffers++; }
    K.ok[i] = 1; K.anchor[i] = a.anchor; K.rule[i] = a.rule;
    for (const h of horizonsFor("kalshi", a)) { const w = horizonWindow(h, a, "kalshi"); if (w) kSlots.add(i, h, w.T, w.from); }
    if (/^KX(NFL|NBA|NHL|MLB|NCAAF|NCAAMB)GAME$/.test(series)) kGameMarkets.push(i);
    if (/^(KX)?FEDDECISION$/.test(series)) kFedMarkets.push({ i, title, ysub: ysub ?? "", a });
  }
}
// slot counts per market (standard slots were added in market order)
for (let s = 0; s < kSlots.n; s++) kSlotCount[kSlots.market[s]]++;
log("kalshi markets in map", K.ticker.length, "standard slots", kSlots.n);

// ==================================================================================== POLYMARKET META
const pMarketFiles = readdirSync(POLY + "markets/").filter((f) => f.endsWith(".parquet")).sort();
const P = { id: [], slug: [], q: [], outs: [], cat: [], top: [], ok: [], gate: [], anchor: [], rule: [], qDate: [], qChanged: [], end: [] };
const tokMap = new Map(); // token -> market*8 + k
const pSlotsStd = slotTable(1 << 20);
for (const f of pMarketFiles) {
  for (const [id, slug, q, outsJ, idsJ, end, cr] of await readRows(POLY + "markets/" + f, ["id", "slug", "question", "outcomes", "clob_token_ids", "end_date", "created_at"])) {
    let outs = []; try { outs = JSON.parse(outsJ || "[]"); } catch { /* ignored */ }
    let toks = []; try { toks = JSON.parse(idsJ || "[]"); } catch { /* ignored */ }
    const [c0, sub] = classify(q, slug, outs); const cat = polymarketCategory(c0, sub);
    const i = P.id.length;
    P.id.push(String(id)); P.slug.push(slug ?? ""); P.q.push(q ?? ""); P.outs.push(outs); P.cat.push(cat); P.top.push(c0);
    P.ok.push(0); P.gate.push(0); P.anchor.push(NaN); P.rule.push(""); P.qDate.push(null); P.qChanged.push(false); P.end.push(ms(end));
    for (let k = 0; k < toks.length && k < 8; k++) tokMap.set(String(toks[k]), i * 8 + k);
    const C = dc("polymarket", cat); C.markets++;
    if (outs.length !== POLYMARKET.outcomesRequired) { bump(C.excluded, outs.length >= 3 && outs.length <= 7 ? "3-7 outcomes" : `outcomes ${outs.length}`); continue; }
    const e = ms(end);
    if (!Number.isFinite(e)) { bump(C.excluded, "null end_date"); continue; }
    const a = polymarketAnchor({ slug, question: q, end: e, created: ms(cr), cat: c0, sub });
    if (a.drop) { bump(C.noAnchor, a.drop); P.gate[i] = 1; continue; }
    if (!polymarketAnchorInRange(a.anchor)) { bump(C.excluded, "anchor after 2025-12-19"); continue; }
    P.gate[i] = 1;
    C.anchored++; bump(C.rules, a.rule); if (a.qChanged) C.questionDateUsed++;
    P.ok[i] = 1; P.anchor[i] = a.anchor; P.rule[i] = a.rule; P.qDate[i] = a.qDate ?? null; P.qChanged[i] = !!a.qChanged;
    for (const h of horizonsFor("polymarket", a)) { const w = horizonWindow(h, a, "polymarket"); if (w) pSlotsStd.add(i, h, w.T, w.from); }
  }
}
log("polymarket markets", P.id.length, "tokens", tokMap.size, "standard slots", pSlotsStd.n);

// ==================================================================================== ENTRY 3 PAIRS
// (1) Games 2025-01-01 .. 2025-11-25: Kalshi game event (league, New York ticker date, team pair
// through the frozen alias table) <-> Polymarket moneyline slug '<league>-<a>-<b>-YYYY-MM-DD'.
// Exactly one candidate on each side, or the game is dropped and counted. The Kalshi market used
// is the 'yes' of the team that is Polymarket outcome 0; outcome 0 is the slug's first team
// (outcome order follows the slug; a team-name check is recorded and a clear disagreement drops
// the game). T: G = the Polymarket moneyline's own kickoff (F3) - 1 h; 1d = kickoff - 24 h.
// (2) Fed: Kalshi FEDDECISION / KXFEDDECISION <-> Polymarket Fed market, same meeting and move.
// T = the Kalshi anchor (the announcement clock) - 1d / 7d / 30d, on both exchanges.
const PAIRS = []; const PAIR_DROPS = { games: {}, fed: {} };
const LEAGUES3 = new Set(SAME_QUESTION.leagues);
const POLY_LG = Object.fromEntries(Object.entries(POLY_LEAGUE_OF).map(([k, v]) => [v, k]));
const words = (x) => String(x ?? "").toLowerCase().normalize("NFD").replace(/[^a-z0-9 ]/g, " ").split(/\s+/).filter((w) => w.length >= 3);
{
  const kByKey = new Map();
  // Kalshi-side drops are counted once per GAME (event), not once per market: a game event has a
  // market for each team (review 2026-12-02; the first count was per market). Events whose team
  // letters do not split into two known codes are counted too (they were skipped silently).
  const kDropped = new Map(); // event -> reason
  for (const i of kGameMarkets) {
    if (!K.ok[i]) continue;
    const g = kalshiGameKey(K.event[i]);
    if (!g) {
      const lg = (K.series[i].match(/^KX(NFL|NBA|NHL|MLB|NCAAF|NCAAMB)GAME$/) || [])[1], td = parseTickerDate(K.event[i]);
      if (lg && LEAGUES3.has(lg) && td && td.precision === "day" && td.date >= SAME_QUESTION.from && td.date <= SAME_QUESTION.to) kDropped.set(K.event[i], `${lg}: Kalshi team letters do not split into two known codes`);
      continue;
    }
    if (!LEAGUES3.has(g.league)) continue;
    if (g.date < SAME_QUESTION.from || g.date > SAME_QUESTION.to) continue;
    if (!g.polyPair) { kDropped.set(K.event[i], `${g.league}: Kalshi team code not in the alias table`); continue; }
    const key = `${g.league}|${g.date}|${[...g.polyPair].sort().join("|")}`;
    let e = kByKey.get(key); if (!e) { e = { events: new Map() }; kByKey.set(key, e); }
    if (!e.events.has(K.event[i])) e.events.set(K.event[i], { pair: g.pair, polyPair: g.polyPair, markets: [] });
    e.events.get(K.event[i]).markets.push(i);
  }
  for (const why of kDropped.values()) bump(PAIR_DROPS.games, why);
  const pByKey = new Map();
  for (let i = 0; i < P.id.length; i++) {
    const g = parsePolyGameSlug(P.slug[i]); if (!g || g.suffix || !POLY_LG[g.league]) continue;
    const L = POLY_LG[g.league]; if (!LEAGUES3.has(L)) continue;
    if (g.date < SAME_QUESTION.from || g.date > SAME_QUESTION.to) continue;
    if (!P.top[i].startsWith("sports")) continue;
    const key = `${L}|${g.date}|${[g.a, g.b].sort().join("|")}`;
    if (!pByKey.has(key)) pByKey.set(key, []);
    pByKey.get(key).push({ i, g });
  }
  const keys = [...new Set([...kByKey.keys(), ...pByKey.keys()])].sort();
  for (const key of keys) {
    const L = key.split("|")[0];
    const ke = kByKey.get(key), pe = pByKey.get(key) ?? [];
    const nk = ke ? ke.events.size : 0;
    if (nk === 0) { bump(PAIR_DROPS.games, `${L}: no Kalshi game`); continue; }
    if (pe.length === 0) { bump(PAIR_DROPS.games, `${L}: no Polymarket moneyline`); continue; }
    if (nk > 1) { bump(PAIR_DROPS.games, `${L}: more than one Kalshi game`); continue; }
    if (pe.length > 1) { bump(PAIR_DROPS.games, `${L}: more than one Polymarket moneyline`); continue; }
    const { i: pi, g } = pe[0];
    if (!P.ok[pi]) { bump(PAIR_DROPS.games, `${L}: Polymarket market excluded or not anchored`); continue; }
    if (P.outs[pi].length !== 2) { bump(PAIR_DROPS.games, `${L}: Polymarket market not two outcomes`); continue; }
    const [ev, info] = [...ke.events][0];
    const al = teamAliases().leagues[L];
    const c0 = info.pair.find((c) => al.kalshiToPoly[c] === g.a), c1 = info.pair.find((c) => al.kalshiToPoly[c] === g.b);
    if (!c0 || !c1 || c0 === c1) { bump(PAIR_DROPS.games, `${L}: outcome-0 team not found in the Kalshi pair`); continue; }
    const kMk = info.markets.find((m) => K.ticker[m] === `${ev}-${c0}`), kOther = info.markets.find((m) => K.ticker[m] === `${ev}-${c1}`);
    if (kMk == null) { bump(PAIR_DROPS.games, `${L}: no Kalshi market for the outcome-0 team`); continue; }
    // name check: Polymarket outcome-0 label against the two Kalshi team names (text only)
    const o0 = new Set(words(P.outs[pi][0]));
    const hit = (m) => m != null && words(K.ysub[m]).some((w) => o0.has(w));
    const nameCheck = hit(kMk) && !hit(kOther) ? "agree" : hit(kOther) && !hit(kMk) ? "disagree" : "unknown";
    if (nameCheck === "disagree") { bump(PAIR_DROPS.games, `${L}: team names put outcome 0 on the other Kalshi market`); continue; }
    const kick = P.anchor[pi];
    const hasG = String(P.rule[pi]).startsWith("game kickoff");
    const pairIdx = PAIRS.length;
    PAIRS.push({ kind: "game", key, league: L, date: g.date, kalshi: kMk, kalshiTeam: c0, poly: pi, polyOutcome0: P.outs[pi][0], nameCheck, ref: kick, refRule: P.rule[pi],
      horizons: hasG ? { pG: kick - HOUR, p1d: kick - DAY } : { p1d: kick - DAY } });
    bump(PAIR_DROPS.games, `${L}: matched`);
    if (!hasG) bump(PAIR_DROPS.games, `${L}: matched but no G (Polymarket end_date is not a kickoff)`);
    void pairIdx;
  }
  // ---- Fed
  const MONTH = { january: 1, february: 2, march: 3, april: 4, may: 5, june: 6, july: 7, august: 8, september: 9, october: 10, november: 11, december: 12 };
  const meetingOf = (text) => { const t = String(text).toLowerCase(); const m1 = t.match(/(january|february|march|april|may|june|july|august|september|october|november|december)\s+(20\d\d)/); const m2 = t.match(/(20\d\d)\s+(january|february|march|april|may|june|july|august|september|october|november|december)/); if (m1) return `${m1[2]}-${String(MONTH[m1[1]]).padStart(2, "0")}`; if (m2) return `${m2[1]}-${String(MONTH[m2[2]]).padStart(2, "0")}`; return null; };
  const kMove = (title) => { const t = String(title); if (/Cut rates by >25/i.test(t)) return "cut 50+"; if (/Cut rates by 25(bps)?\b/i.test(t)) return "cut 25"; if (/Hike rates by 0(bps)?\b/i.test(t)) return "hold"; if (/Hike rates by 25(bps)?\b/i.test(t) && !/>25/.test(t)) return "hike 25"; return null; };
  const pMove = (q) => { const t = String(q); if (!/\bFed\b/i.test(t) || !/meeting/i.test(t)) return null; if (/\bno change\b/i.test(t)) return "hold"; if (/\b(decrease|decreases|lower|cut)\b.*\b50\+? ?bps\b/i.test(t)) return "cut 50+"; if (/\b(decrease|decreases|lower|cut)\b.*\b25 ?bps\b/i.test(t)) return "cut 25"; if (/\b(increase|increases|raise|raises|hike)\b.*\b25\+? ?bps\b/i.test(t)) return "hike 25"; return null; };
  const inFed = (mt) => mt && mt >= SAME_QUESTION.fedFrom && mt <= SAME_QUESTION.fedTo;
  const kF = new Map(), pF = new Map();
  for (const r of kFedMarkets) { const mv = kMove(r.title), mt = meetingOf(r.title); if (!mv || !inFed(mt)) continue; const k = `${mt}|${mv}`; if (!kF.has(k)) kF.set(k, []); kF.get(k).push(r); }
  for (let i = 0; i < P.id.length; i++) { const mv = pMove(P.q[i]); if (!mv) continue; const mt = meetingOf(P.q[i]); if (!inFed(mt)) continue; const k = `${mt}|${mv}`; if (!pF.has(k)) pF.set(k, []); pF.get(k).push(i); }
  for (const k of [...new Set([...kF.keys(), ...pF.keys()])].sort()) {
    const ks = kF.get(k) ?? [], ps = pF.get(k) ?? [];
    const mv = k.split("|")[1];
    if (!ks.length) { bump(PAIR_DROPS.fed, `${mv}: no Kalshi market`); continue; }
    if (!ps.length) { bump(PAIR_DROPS.fed, `${mv}: no Polymarket market`); continue; }
    if (ks.length > 1) { bump(PAIR_DROPS.fed, `${mv}: more than one Kalshi market`); continue; }
    if (ps.length > 1) { bump(PAIR_DROPS.fed, `${mv}: more than one Polymarket market`); continue; }
    const pi = ps[0];
    if (!P.ok[pi]) { bump(PAIR_DROPS.fed, `${mv}: Polymarket market excluded or not anchored`); continue; }
    const ref = ks[0].a.anchor;
    PAIRS.push({ kind: "fed", key: k, league: mv, date: k.split("|")[0], kalshi: ks[0].i, kalshiTeam: "", poly: pi, polyOutcome0: P.outs[pi][0], nameCheck: "", ref, refRule: K.rule[ks[0].i],
      horizons: { p1d: ref - DAY, p7d: ref - 7 * DAY, p30d: ref - 30 * DAY } });
    bump(PAIR_DROPS.fed, `${mv}: matched`);
  }
}
// pair slots on both exchanges (a lead-lag block for each pG slot)
const kPairSlots = slotTable(1 << 14), pPairSlots = slotTable(1 << 14);
let nLL = 0;
for (let pi = 0; pi < PAIRS.length; pi++) {
  const pr = PAIRS[pi];
  for (const [h, T] of Object.entries(pr.horizons)) {
    const ll = h === "pG" ? nLL++ : -1;
    pr[h + "_ll"] = ll;
    kPairSlots.add(pr.kalshi, h, T, T - PAIR_WIN[h], pi, ll);
    pPairSlots.add(pr.poly, h, T, T - PAIR_WIN[h], pi, ll);
  }
}
log("entry-3 pairs", PAIRS.length, "games", PAIRS.filter((p) => p.kind === "game").length, "fed", PAIRS.filter((p) => p.kind === "fed").length, "pair slots", kPairSlots.n);
// per-market lists of pair slots
const listByMarket = (S) => { const m = new Map(); for (let s = 0; s < S.n; s++) { const k = S.market[s]; if (!m.has(k)) m.set(k, []); m.get(k).push(s); } return m; };
const kPairByMarket = listByMarket(kPairSlots);

// ==================================================================================== row writing
const COLS = ["exchange", "market", "event", "series", "category", "top_category", "rule", "horizon", "anchor_ms", "anchor_ny", "t_ms", "window_from_ms", "cluster",
  "price_cents", "band", "fills", "window_contracts", "window_usdc", "distinct_tx", "last_fill_cents", "last_fill_age_ms", "before_t_contracts", "before_t_usdc",
  "taker_a_n", "taker_a_contracts", "taker_a_cents", "taker_a_fee", "taker_b_n", "taker_b_contracts", "taker_b_cents", "taker_b_fee",
  "seen", "discover_excluded", "election_window", "in_outer_bounds", "question_date_ms", "question_date_used", "decided_before_t"];
const FINAL_COLS = [...COLS, "half"];
const fx = (v, d) => (v == null || !Number.isFinite(v) ? "" : d == null ? String(v) : (+v.toFixed(d)).toString());
const clean = (s) => String(s ?? "").replace(/[\t\r\n]/g, " ");
class Lines { constructor(path) { this.path = path; this.fd = openSync(path, "w"); this.buf = []; this.n = 0; } push(line) { this.buf.push(line); this.n++; if (this.buf.length >= 5000) this.flush(); } flush() { if (this.buf.length) writeSync(this.fd, this.buf.join("\n") + "\n"); this.buf = []; } close() { this.flush(); closeSync(this.fd); } }
const dateCount = { kalshi: new Map(), polymarket: new Map() }; // category -> Map(date -> n) of eligible rows
const addDate = (ex, cat, d) => { let m = dateCount[ex].get(cat); if (!m) { m = new Map(); dateCount[ex].set(cat, m); } m.set(d, (m.get(d) ?? 0) + 1); };

// ==================================================================================== KALSHI PASS
const K_TMP = OUT + "kalshi-rows.tmp.tsv", K_PASS = OUT + "kalshi-pass.json";
let kPass;
if (existsSync(K_PASS) && existsSync(K_TMP) && !TIME_SAMPLE) {
  kPass = JSON.parse(readFileSync(K_PASS, "utf8"));
  log("kalshi pass: resumed from cache", kPass.rows, "rows");
} else if (!TIME_SAMPLE) {
  log("kalshi pass: start,", kTradeFiles.length, "files");
  const out = new Lines(K_TMP + ".part"); out.push(COLS.join("\t"));
  const TC = { trades: 0, unmappedTrades: 0, tradesOnExcludedOrUnanchored: 0, yesPrice0or100: 0, afterClose: 0, used: 0, runsNotSorted: 0, tickersWithTrades: 0, mappedMarketsWithoutTrades: 0 };
  const pairRes = {};
  const seenTicker = new Uint8Array(K.ticker.length);
  // run buffers
  let cap = 1 << 16, rt = new Float64Array(cap), rc = new Float64Array(cap), rw = new Float64Array(cap), rs = new Uint8Array(cap), rn = 0, curTk = null;
  const grow = () => {
    cap *= 2;
    const a = new Float64Array(cap); a.set(rt); rt = a;
    const b = new Float64Array(cap); b.set(rc); rc = b;
    const c = new Float64Array(cap); c.set(rw); rw = c;
    const d = new Uint8Array(cap); d.set(rs); rs = d;
  };
  const flush = () => {
    if (curTk == null || rn === 0) return;
    const mi = kIdx.get(curTk);
    if (mi === undefined) { TC.unmappedTrades += rn; return; }
    seenTicker[mi] = 1; TC.tickersWithTrades++;
    const cat = K.cat[mi];
    if (!K.ok[mi]) { TC.tradesOnExcludedOrUnanchored += rn; return; }
    // keep trades: yes_price not 0/100, created_time <= close_time
    const close = K.close[mi];
    let n = 0; const idx = [];
    for (let j = 0; j < rn; j++) { if (rc[j] <= 0 || rc[j] >= 100) { TC.yesPrice0or100++; continue; } if (rt[j] > close) { TC.afterClose++; continue; } idx.push(j); n++; }
    TC.used += n;
    // ascending time (runs are stored newest first; checked)
    idx.reverse();
    let sorted = true; for (let j = 1; j < n; j++) if (rt[idx[j]] < rt[idx[j - 1]]) { sorted = false; break; }
    if (!sorted) { TC.runsNotSorted++; idx.sort((a, b) => rt[a] - rt[b] || b - a); }
    const t = new Float64Array(n), c = new Float64Array(n), w = new Float64Array(n), sd = new Uint8Array(n);
    for (let j = 0; j < n; j++) { const q = idx[j]; t[j] = rt[q]; c[j] = rc[q]; w[j] = rw[q]; sd[j] = rs[q]; }
    const cw = new Float64Array(n + 1), cu = new Float64Array(n + 1);
    for (let j = 0; j < n; j++) { cw[j + 1] = cw[j] + w[j]; cu[j + 1] = cu[j] + (w[j] * c[j]) / 100; }
    const lb = (x) => { let lo = 0, hi = n; while (lo < hi) { const m = (lo + hi) >> 1; if (t[m] < x) lo = m + 1; else hi = m; } return lo; };
    const evalSlot = (h, T, from) => {
      const iF = lb(from), iT = lb(T);
      const fills = []; for (let j = iF; j < iT; j++) fills.push({ t: t[j], cents: c[j], w: w[j] });
      const p = priceAtT(fills, from, T);
      let distinct = 0; for (let j = iF; j < iT; j++) if (j === iF || t[j] !== t[j - 1]) distinct++;
      const s = { exchange: "kalshi", horizon: AGE_KEY[h], T, closeTime: close, distinctTx: distinct, windowUsdc: cu[iT] - cu[iF], windowContracts: p ? p.w : 0,
        lastFillMs: iT > 0 ? t[iT - 1] : -Infinity, beforeTUsdc: cu[iT], beforeTContracts: cw[iT] };
      const why = p ? ineligibleReason(s) : (close > T ? "no fill in window" : "closed before T");
      // taker trades in [T - 24h, T)
      const iA = lb(T - TAKER.windowBeforeT);
      const tk = { yn: 0, yc: 0, yv: 0, yf: 0, nn: 0, nc: 0, nv: 0, nf: 0 };
      for (let j = iA; j < iT; j++) {
        if (sd[j] === 1) { tk.yn++; tk.yc += w[j]; tk.yv += w[j] * c[j]; tk.yf += FEES.kalshiGeneral(c[j] / 100, w[j]); }
        else if (sd[j] === 2) { const pc = 100 - c[j]; tk.nn++; tk.nc += w[j]; tk.nv += w[j] * pc; tk.nf += FEES.kalshiGeneral(pc / 100, w[j]); }
      }
      return { p, s, why, tk };
    };
    const a0 = K.anchor[mi], series = K.series[mi];
    for (let s = kSlotStart[mi], e = s + kSlotCount[mi]; s < e; s++) {
      const h = HS[kSlots.h[s]], T = kSlots.T[s], from = kSlots.from[s];
      const r = evalSlot(h, T, from);
      if (r.why) { slotDrop("kalshi", cat, h, r.why); continue; }
      slotOk("kalshi", cat, h);
      // The price is rounded to the 6 decimals written in the row BEFORE the band, seen and
      // discover marks are taken, so a VWAP of exactly 50 that floating point gives as 49.9999999
      // lands in [50,60) and the band always agrees with the price written (review 2026-12-02).
      const v = +r.p.vwap.toFixed(6), ad = nyDate(a0);
      addDate("kalshi", cat, ad);
      out.push([
        "kalshi", K.ticker[mi], K.event[mi], series, cat, cat, clean(K.rule[mi]), h, a0, ad, T, from, clean(clusterKey(cat, a0)),
        fx(v, 6), bandOf(v), r.p.n, fx(r.p.w, 2), fx(r.s.windowUsdc, 4), r.s.distinctTx, fx(r.p.lastCents, 4), Math.round(r.p.lastAgeMs), fx(r.s.beforeTContracts, 2), fx(r.s.beforeTUsdc, 4),
        r.tk.yn, fx(r.tk.yc, 2), r.tk.yc > 0 ? fx(r.tk.yv / r.tk.yc, 6) : "", fx(r.tk.yf, 4), r.tk.nn, fx(r.tk.nc, 2), r.tk.nc > 0 ? fx(r.tk.nv / r.tk.nc, 6) : "", fx(r.tk.nf, 4),
        seenInAtlas(series, v) ? 1 : 0, excludedFromDiscover(series, v) ? 1 : 0, inElectionWindow("kalshi", cat, a0) ? 1 : 0, a0 >= KALSHI.first && nyDate(a0) <= "2025-11-25" ? 1 : 0, "", "", "",
      ].join("\t"));
    }
    for (const s of kPairByMarket.get(mi) ?? []) {
      const h = HS[kPairSlots.h[s]], T = kPairSlots.T[s], from = kPairSlots.from[s];
      const r = evalSlot(h, T, from);
      const res = { why: r.why, vwap: r.p ? r.p.vwap : null, fills: r.p ? r.p.n : 0, contracts: r.p ? r.p.w : 0, distinct: r.s.distinctTx, lastAgeMs: r.p ? r.p.lastAgeMs : null, beforeT: r.s.beforeTContracts };
      if (kPairSlots.ll[s] >= 0) { // 5-minute VWAPs in [T - 6h, T)
        const sw = new Float64Array(LL_B), swp = new Float64Array(LL_B), st = T - LL_B * LL.bucket;
        for (let j = lb(st), e = lb(T); j < e; j++) { const b = Math.floor((t[j] - st) / LL.bucket); sw[b] += w[j]; swp[b] += w[j] * c[j]; }
        res.ll = Array.from(sw, (x, b) => (x > 0 ? +(swp[b] / x).toFixed(4) : null));
      }
      pairRes[`${kPairSlots.pair[s]}|${h}`] = res;
    }
  };
  let files = 0;
  for (const f of kTradeFiles) {
    for (const [tk, cnt, yp, side, ct] of await readRows(KDIR + "trades/" + f, ["ticker", "count", "yes_price", "taker_side", "created_time"])) {
      TC.trades++;
      if (tk !== curTk) { flush(); curTk = tk; rn = 0; }
      if (rn === cap) grow();
      rt[rn] = ms(ct); rc[rn] = Number(yp); rw[rn] = Number(cnt); rs[rn] = side === "yes" ? 1 : side === "no" ? 2 : 0; rn++;
    }
    if (++files % 1000 === 0) log(`kalshi ${files}/${kTradeFiles.length} rss ${(process.memoryUsage().rss / 1e6) | 0}MB`);
  }
  flush();
  out.close();
  for (let i = 0; i < K.ticker.length; i++) if (!seenTicker[i]) { TC.mappedMarketsWithoutTrades++; if (K.ok[i]) dc("kalshi", K.cat[i]).noTrades++; }
  const dates = Object.fromEntries([...dateCount.kalshi].map(([k, m]) => [k, Object.fromEntries(m)]));
  kPass = { rows: out.n - 1, tradeCounts: TC, drops: DROPS.kalshi, dates, pairRes, map: KMAP, scheduled: { anchored: kSchedAnchored, anchorDiffersFromClose: kSchedDiffers } };
  renameSync(K_TMP + ".part", K_TMP);
  writeFileSync(K_PASS, JSON.stringify(kPass));
  log("kalshi pass: done", kPass.rows, "rows", JSON.stringify(TC));
}
if (kPass) { DROPS.kalshi = kPass.drops; dateCount.kalshi = new Map(Object.entries(kPass.dates).map(([k, o]) => [k, new Map(Object.entries(o))])); }

// ==================================================================================== POLYMARKET PASS
const pTradeFiles = readdirSync(POLY + "trades/").filter((f) => f.endsWith(".parquet")).sort(byNum);
const P_TMP = OUT + "polymarket-rows.tmp.tsv", P_PASS = OUT + "polymarket-pass.json", P_STATE = OUT + "polymarket-state.bin", P_STATE_J = OUT + "polymarket-state.json";
const NM = P.id.length;
// merge standard and pair slots into one table, slot ranges per market
const pAll = slotTable(pSlotsStd.n + pPairSlots.n + 16);
const pStart = new Int32Array(NM + 1);
{
  const byM = Array.from({ length: NM }, () => []);
  for (let s = 0; s < pSlotsStd.n; s++) byM[pSlotsStd.market[s]].push([pSlotsStd, s]);
  for (let s = 0; s < pPairSlots.n; s++) byM[pPairSlots.market[s]].push([pPairSlots, s]);
  for (let m = 0; m < NM; m++) { pStart[m] = pAll.n; for (const [S, s] of byM[m]) pAll.add(m, HS[S.h[s]], S.T[s], S.from[s], S.pair[s], S.ll[s]); }
  pStart[NM] = pAll.n;
}
const NS = pAll.n;
// accumulator fields per slot
const F = ["wW", "wWP", "wUsdc", "wN", "wTx", "prevTx", "lastT", "lastCents", "bW", "bUsdc", "t0n", "t0tok", "t0usdc", "t0fee", "t1n", "t1tok", "t1usdc", "t1fee"];
const NF = F.length; const FI = Object.fromEntries(F.map((k, i) => [k, i]));
const GR = INTEGRITY.lastFills; // ring of the last 10 fills per market (integrity gate input)
function newState() {
  return { acc: new Float64Array(NS * NF), gT: new Float64Array(NM * GR).fill(-Infinity), gP: new Float64Array(NM * GR), gW: new Float64Array(NM * GR), gN: new Float64Array(NM), gLast: new Float64Array(NM).fill(-Infinity),
    llW: new Float64Array(Math.max(1, nLL) * LL_B), llWP: new Float64Array(Math.max(1, nLL) * LL_B), next: 0, C: { files: 0, rows: 0, summaryRows: 0, summaryBuys: 0, summarySellsIgnored: 0, noUsdcSide: 0, unmappedRows: 0, unmappedUsdc: 0, excludedMarketRows: 0, noBlockTime: 0, fillRows: 0, fillsUsed: 0, byCategoryExcludedRows: {} } };
}
const fingerprint = createHash("sha256").update(`${NM}|${NS}|${nLL}|${tokMap.size}|${pTradeFiles.length}|${pTradeFiles.at(-1)}`).digest("hex").slice(0, 16);
const STATE_ARRAYS = ["acc", "gT", "gP", "gW", "gN", "gLast", "llW", "llWP"];
function saveState(S) {
  const parts = STATE_ARRAYS.map((k) => Buffer.from(S[k].buffer, S[k].byteOffset, S[k].byteLength));
  writeFileSync(P_STATE + ".part", Buffer.concat(parts)); renameSync(P_STATE + ".part", P_STATE);
  writeFileSync(P_STATE_J, JSON.stringify({ fingerprint, next: S.next, C: S.C, lengths: STATE_ARRAYS.map((k) => S[k].length) }));
}
function loadState() {
  if (!existsSync(P_STATE) || !existsSync(P_STATE_J)) return null;
  const j = JSON.parse(readFileSync(P_STATE_J, "utf8")); if (j.fingerprint !== fingerprint) { log("polymarket state: fingerprint differs, starting over"); return null; }
  const S = newState(); const buf = readFileSync(P_STATE); let off = 0;
  STATE_ARRAYS.forEach((k, i) => { const n = j.lengths[i]; if (n !== S[k].length) throw new Error("state length mismatch " + k); const bytes = n * 8; S[k].set(new Float64Array(buf.buffer.slice(buf.byteOffset + off, buf.byteOffset + off + bytes))); off += bytes; });
  S.next = j.next; S.C = j.C; return S;
}

async function polyPass(files, S, checkpointEvery) {
  const bt = blockTimeLookup();
  const acc = S.acc, C = S.C;
  const EXC = POLYMARKET.exchangeContracts;
  const cols = ["block_number", "transaction_hash", "taker", "maker_asset_id", "taker_asset_id", "maker_amount", "taker_amount", "fee"];
  const tStart = Date.now();
  for (let fi = S.next; fi < files.length; fi++) {
    const rows = await readRows(POLY + "trades/" + files[fi], cols);
    for (const [bn, tx, taker, ma, ta, mAmt, tAmt, fee] of rows) {
      C.rows++;
      const d = polyFillPrice(ma, ta, mAmt, tAmt);
      if (!d) { C.noUsdcSide++; continue; }
      const v = tokMap.get(d.token);
      if (v === undefined) { C.unmappedRows++; C.unmappedUsdc += d.usdc; continue; }
      const mi = Math.floor(v / 8), k = v % 8;
      const summary = EXC.has(String(taker).toLowerCase());
      if (!P.ok[mi] && !P.gate[mi]) { C.excludedMarketRows++; bump(C.byCategoryExcludedRows, P.cat[mi]); continue; }
      const t = bt(Number(bn)) * 1000;
      if (!Number.isFinite(t)) { C.noBlockTime++; continue; }
      if (summary) {
        C.summaryRows++;
        if (String(ma) !== "0") { C.summarySellsIgnored++; continue; } // a sell of a token is ignored (F12)
        C.summaryBuys++;
        if (!P.ok[mi]) continue;
        const fT = Number(fee) / 1e6;
        for (let s = pStart[mi], e = pStart[mi + 1]; s < e; s++) {
          const T = pAll.T[s]; if (!(t >= T - TAKER.windowBeforeT && t < T)) continue;
          const o = s * NF + (k === 0 ? FI.t0n : FI.t1n);
          acc[o] += 1; acc[o + 1] += d.tokens; acc[o + 2] += d.usdc; acc[o + 3] += fT;
        }
        continue;
      }
      C.fillRows++;
      const cents = 100 * (k === 0 ? d.p : 1 - d.p);
      // integrity gate input: the 10 latest fills of the market (outcome-0 cents, tokens), any order
      if (P.gate[mi]) {
        const b = mi * GR; let minJ = b;
        for (let j = b + 1; j < b + GR; j++) if (S.gT[j] < S.gT[minJ]) minJ = j;
        if (t >= S.gT[minJ]) { S.gT[minJ] = t; S.gP[minJ] = cents; S.gW[minJ] = d.tokens; }
        S.gN[mi]++; if (t > S.gLast[mi]) S.gLast[mi] = t;
      }
      if (!P.ok[mi]) continue;
      C.fillsUsed++;
      const txKey = parseInt(String(tx).slice(2, 15), 16);
      for (let s = pStart[mi], e = pStart[mi + 1]; s < e; s++) {
        const T = pAll.T[s]; if (!(t < T)) continue;
        const o = s * NF;
        acc[o + FI.bW] += d.tokens; acc[o + FI.bUsdc] += d.usdc;
        if (t >= pAll.from[s]) {
          acc[o + FI.wW] += d.tokens; acc[o + FI.wWP] += d.tokens * cents; acc[o + FI.wUsdc] += d.usdc; acc[o + FI.wN] += 1;
          if (acc[o + FI.wTx] === 0 || acc[o + FI.prevTx] !== txKey) { acc[o + FI.wTx] += 1; acc[o + FI.prevTx] = txKey; }
          if (acc[o + FI.wN] === 1 || t >= acc[o + FI.lastT]) { acc[o + FI.lastT] = t; acc[o + FI.lastCents] = cents; }
        }
        const li = pAll.ll[s];
        if (li >= 0) { const st = T - LL_B * LL.bucket; if (t >= st) { const bI = li * LL_B + Math.floor((t - st) / LL.bucket); S.llW[bI] += d.tokens; S.llWP[bI] += d.tokens * cents; } }
      }
    }
    C.files++; S.next = fi + 1;
    if (C.files % 500 === 0) { const el = (Date.now() - tStart) / 1000, done = fi + 1 - (S.startedAt ?? 0); log(`polymarket ${fi + 1}/${files.length} ${el.toFixed(0)}s, about ${((el / done) * (files.length - fi - 1) / 60).toFixed(1)} min left, rss ${(process.memoryUsage().rss / 1e6) | 0}MB`); }
    if (checkpointEvery && C.files % checkpointEvery === 0) saveState(S);
  }
  return S;
}

if (TIME_SAMPLE) {
  const pick = []; for (let i = 0; i < TIME_SAMPLE; i++) pick.push(pTradeFiles[Math.floor((i * pTradeFiles.length) / TIME_SAMPLE)]);
  const S = newState(); const ts = Date.now();
  await polyPass(pick, S, 0);
  const sec = (Date.now() - ts) / 1000;
  console.log(JSON.stringify({ timeSample: { files: pick.length, rows: S.C.rows, seconds: +sec.toFixed(1), secondsPerFile: +(sec / pick.length).toFixed(4), fullPassMinutes: +((sec / pick.length) * pTradeFiles.length / 60).toFixed(1), rssMB: (process.memoryUsage().rss / 1e6) | 0 } }));
  process.exit(0);
}

let pPass;
if (existsSync(P_PASS) && existsSync(P_TMP)) {
  pPass = JSON.parse(readFileSync(P_PASS, "utf8"));
  log("polymarket pass: resumed from cache", pPass.rows, "rows");
} else {
  let S = loadState();
  if (S) log("polymarket pass: resuming at file", S.next, "of", pTradeFiles.length); else S = newState();
  S.startedAt = S.next;
  log("polymarket pass: start,", pTradeFiles.length - S.next, "files to read");
  await polyPass(pTradeFiles, S, 2000);
  saveState(S);
  log("polymarket pass: trades read", JSON.stringify(S.C));
  // ---- slot summaries -> rows
  const acc = S.acc;
  const out = new Lines(P_TMP + ".part"); out.push(COLS.join("\t"));
  const pairRes = {};
  const marketHasFill = new Uint8Array(NM);
  for (let m = 0; m < NM; m++) if (S.gN[m] > 0) marketHasFill[m] = 1;
  for (let m = 0; m < NM; m++) {
    if (!P.ok[m]) continue;
    const cat = P.cat[m], a0 = P.anchor[m];
    if (!marketHasFill[m]) dc("polymarket", cat).noTrades++;
    for (let s = pStart[m]; s < pStart[m + 1]; s++) {
      const h = HS[pAll.h[s]], T = pAll.T[s], from = pAll.from[s], o = s * NF;
      const n = acc[o + FI.wN];
      // Rounded to the 6 decimals written in the row before the band is taken (see the Kalshi pass):
      // token-weighted sums of usdc/tokens put 71 VWAPs of exactly 2, 5, 10, ... 50 ... 98 a hair
      // below the edge, in the band beneath (review 2026-12-02).
      const vw = n > 0 ? +(acc[o + FI.wWP] / acc[o + FI.wW]).toFixed(6) : null;
      const lastT = n > 0 ? acc[o + FI.lastT] : -Infinity;
      const sInfo = { exchange: "polymarket", horizon: AGE_KEY[h], T, distinctTx: acc[o + FI.wTx], windowUsdc: acc[o + FI.wUsdc], windowContracts: acc[o + FI.wW], lastFillMs: lastT, beforeTUsdc: acc[o + FI.bUsdc], beforeTContracts: acc[o + FI.bW] };
      let why = n > 0 && acc[o + FI.wW] > 0 ? ineligibleReason(sInfo) : "no fill in window";
      if (!why && bandOf(vw) == null) why = "price outside 0 to 100"; // fills priced above $1 per token; counted
      if (pAll.pair[s] >= 0) {
        const res = { why, vwap: vw, fills: n, contracts: acc[o + FI.wW], distinct: acc[o + FI.wTx], lastAgeMs: n > 0 ? T - lastT : null, beforeT: acc[o + FI.bW], beforeTUsdc: acc[o + FI.bUsdc] };
        const li = pAll.ll[s];
        if (li >= 0) res.ll = Array.from({ length: LL_B }, (_, b) => (S.llW[li * LL_B + b] > 0 ? +(S.llWP[li * LL_B + b] / S.llW[li * LL_B + b]).toFixed(4) : null));
        pairRes[`${pAll.pair[s]}|${h}`] = res;
        continue;
      }
      if (why) { slotDrop("polymarket", cat, h, why); continue; }
      slotOk("polymarket", cat, h);
      const qd = P.qDate[m], decided = decidedBeforeT(qd, T);
      if (decided) dc("polymarket", cat).decidedAwaitingSettlement++;
      const ad = nyDate(a0);
      addDate("polymarket", cat, ad);
      const t0n = acc[o + FI.t0n], t1n = acc[o + FI.t1n];
      out.push([
        "polymarket", P.id[m], P.id[m], clean(P.slug[m]), cat, P.top[m], clean(P.rule[m]), h, a0, ad, T, from, clean(clusterKey(cat, a0)),
        fx(vw, 6), bandOf(vw), n, fx(acc[o + FI.wW], 4), fx(acc[o + FI.wUsdc], 4), acc[o + FI.wTx], fx(acc[o + FI.lastCents], 4), Math.round(T - lastT), fx(acc[o + FI.bW], 4), fx(acc[o + FI.bUsdc], 4),
        t0n, fx(acc[o + FI.t0tok], 4), acc[o + FI.t0tok] > 0 ? fx((100 * acc[o + FI.t0usdc]) / acc[o + FI.t0tok], 6) : "", fx(acc[o + FI.t0fee], 6),
        t1n, fx(acc[o + FI.t1tok], 4), acc[o + FI.t1tok] > 0 ? fx((100 * acc[o + FI.t1usdc]) / acc[o + FI.t1tok], 6) : "", fx(acc[o + FI.t1fee], 6),
        "", "", inElectionWindow("polymarket", cat, a0) ? 1 : 0, a0 >= POLYMARKET.first && polymarketAnchorInRange(a0) ? 1 : 0, qd ?? "", P.qChanged[m] ? 1 : 0, decided ? 1 : 0,
      ].join("\t"));
    }
  }
  out.close();
  // gate input: per market (2 outcomes, gate universe), the last-10-fill VWAP in outcome-0 cents and
  // whether it had at least 5 fills in the 48 h before its last fill. Prices only; no outcome here.
  const gate = [];
  for (let m = 0; m < NM; m++) {
    if (!P.gate[m] || S.gN[m] === 0) continue;
    let sw = 0, swp = 0, in48 = 0; const last = S.gLast[m];
    for (let j = m * GR; j < m * GR + GR; j++) { if (!Number.isFinite(S.gT[j])) continue; sw += S.gW[j]; swp += S.gW[j] * S.gP[j]; if (S.gT[j] >= last - 48 * HOUR) in48++; }
    // 'at least 5 fills in the 48 h before their last fill': the last fill itself is not counted (F11)
    if (in48 - 1 >= INTEGRITY.minFillsIn48h && sw > 0) gate.push([P.id[m], +(swp / sw).toFixed(6)]);
  }
  writeFileSync(OUT + "polymarket-gate-input.json", JSON.stringify(gate));
  const dates = Object.fromEntries([...dateCount.polymarket].map(([k, mm]) => [k, Object.fromEntries(mm)]));
  pPass = { rows: out.n - 1, tradeCounts: S.C, drops: DROPS.polymarket, dates, pairRes, gateMarkets: gate.length };
  renameSync(P_TMP + ".part", P_TMP);
  writeFileSync(P_PASS, JSON.stringify(pPass));
  log("polymarket pass: done", pPass.rows, "rows");
}
DROPS.polymarket = pPass.drops; dateCount.polymarket = new Map(Object.entries(pPass.dates).map(([k, o]) => [k, new Map(Object.entries(o))]));

// ==================================================================================== FINALIZE
// Split date per exchange x category: the median New York anchor date of the eligible rows
// (all horizons), lower median for an even count (cells.mjs medianDate on the expanded list).
const MEDIANS = { kalshi: {}, polymarket: {} };
for (const ex of ["kalshi", "polymarket"]) for (const [cat, m] of [...dateCount[ex]].sort((a, b) => (a[0] < b[0] ? -1 : 1))) {
  const ds = [...m.keys()].sort(); let tot = 0; for (const d of ds) tot += m.get(d);
  const k = Math.floor((tot - 1) / 2); let run = 0, med = null;
  for (const d of ds) { run += m.get(d); if (run > k) { med = d; break; } }
  MEDIANS[ex][cat] = { median: med, eligibleRows: tot };
}
// sanity: the counting median equals cells.mjs medianDate on a small category
{ const [cat, m] = [...dateCount.kalshi].find(([, mm]) => [...mm.values()].reduce((a, b) => a + b, 0) < 5000) ?? []; if (cat) { const list = []; for (const [d, n] of m) for (let i = 0; i < n; i++) list.push(d); if (medianDate(list) !== MEDIANS.kalshi[cat].median) throw new Error("median check failed"); } }

const FILES = {
  kalshi: OUT + "kalshi-snapshot.tsv", polymarket: OUT + "polymarket-snapshot.tsv", pairs: OUT + "matched-questions.tsv", leadlag: OUT + "matched-leadlag.json",
  drops: OUT + "drop-counts.json", medians: OUT + "median-dates.json", power: OUT + "power-table.tsv",
};
const power = new Map(); // cellId -> { disc:{markets, events:Set, clusters:Set}, conf:{markets, events:Map(ev->[n,sumPQ]), clusters:Set} }
async function finalizeRows(ex, tmp, outPath) {
  const out = new Lines(outPath); let header = null; const ci = {};
  const rl = createInterface({ input: createReadStream(tmp), crlfDelay: Infinity });
  for await (const line of rl) {
    if (!header) { header = line.split("\t"); header.forEach((h, i) => (ci[h] = i)); out.push(FINAL_COLS.join("\t")); continue; }
    if (!line) continue;
    const r = line.split("\t");
    const cat = r[ci.category], med = MEDIANS[ex][cat]?.median;
    const half = r[ci.anchor_ny] < med ? "discover" : "confirm";
    out.push(line + "\t" + half);
    // entry 2 power table: rows entry 2 may use (its exclusions applied)
    if (r[ci.discover_excluded] === "1" || r[ci.decided_before_t] === "1" || r[ci.election_window] === "1" || r[ci.in_outer_bounds] !== "1") continue;
    const id = `${ex}|${cat}|${r[ci.horizon]}|${r[ci.band]}`;
    let c = power.get(id);
    if (!c) { c = { ex, cat, h: r[ci.horizon], band: r[ci.band], disc: { markets: 0, events: new Set(), clusters: new Set() }, conf: { markets: 0, events: new Map(), clusters: new Set() } }; power.set(id, c); }
    const H = half === "discover" ? c.disc : c.conf; H.markets++; H.clusters.add(r[ci.cluster]);
    if (half === "discover") H.events.add(r[ci.event]);
    else { const p = +r[ci.price_cents] / 100; let e = H.events.get(r[ci.event]); if (!e) { e = []; H.events.set(r[ci.event], e); } e.push(p); }
  }
  out.close();
  return out.n - 1;
}
const rowsK = await finalizeRows("kalshi", K_TMP, FILES.kalshi);
const rowsP = await finalizeRows("polymarket", P_TMP, FILES.polymarket);
log("snapshots written", rowsK, rowsP);

// power table: MDE = 2.58 sqrt(sum w^2 p(1-p)) / sum w on confirm-half rows, Kalshi w = 1/(markets of the event in the cell)
{
  const out = new Lines(FILES.power);
  out.push(["cell_id", "exchange", "category", "horizon", "band", "discover_markets", "discover_events", "discover_clusters", "confirm_markets", "confirm_events", "confirm_clusters", "mde_points", "power_ok"].join("\t"));
  for (const id of [...power.keys()].sort()) {
    const c = power.get(id);
    // one {w, p} per confirm-half market; Kalshi w = 1 / (markets of its event in the cell); frozen mdePoints
    const rows = []; for (const ps of c.conf.events.values()) { const w = c.ex === "kalshi" ? 1 / ps.length : 1; for (const p of ps) rows.push({ w, p }); }
    const mde = mdePoints(rows);
    const ce = c.conf.events.size, cc = c.conf.clusters.size;
    const ok = mde <= POWER.maxMdePoints && ce >= POWER.minConfirmEvents && cc >= POWER.minConfirmClusters;
    out.push([clean(id), c.ex, clean(c.cat), c.h, c.band, c.disc.markets, c.disc.events.size, c.disc.clusters.size, c.conf.markets, ce, cc, Number.isFinite(mde) ? mde.toFixed(4) : "", ok ? 1 : 0].join("\t"));
  }
  out.close();
}

// matched questions
{
  const out = new Lines(FILES.pairs); const ll = [];
  out.push(["pair_id", "kind", "league_or_move", "date_or_meeting", "kalshi_market", "kalshi_event", "kalshi_team", "polymarket_market", "polymarket_slug", "polymarket_outcome0", "name_check", "reference_ms", "reference_rule", "horizon", "t_ms", "t_ny_date",
    "kalshi_price_cents", "kalshi_fills", "kalshi_contracts", "kalshi_distinct_tx", "kalshi_last_fill_age_ms", "kalshi_drop", "polymarket_price_cents", "polymarket_fills", "polymarket_tokens", "polymarket_distinct_tx", "polymarket_last_fill_age_ms", "polymarket_drop", "both_eligible"].join("\t"));
  for (let pi = 0; pi < PAIRS.length; pi++) {
    const pr = PAIRS[pi];
    for (const [h, T] of Object.entries(pr.horizons)) {
      const kr = kPass.pairRes[`${pi}|${h}`] ?? { why: "no trades" }, prr = pPass.pairRes[`${pi}|${h}`] ?? { why: "no trades" };
      out.push([pi, pr.kind, clean(pr.league), pr.date, K.ticker[pr.kalshi], K.event[pr.kalshi], pr.kalshiTeam, P.id[pr.poly], clean(P.slug[pr.poly]), clean(pr.polyOutcome0), pr.nameCheck, pr.ref, clean(pr.refRule), h.slice(1), T, nyDate(T),
        kr.why ? "" : fx(kr.vwap, 6), kr.fills ?? 0, fx(kr.contracts ?? 0, 2), kr.distinct ?? 0, kr.lastAgeMs == null ? "" : Math.round(kr.lastAgeMs), kr.why ?? "",
        prr.why ? "" : fx(prr.vwap, 6), prr.fills ?? 0, fx(prr.contracts ?? 0, 4), prr.distinct ?? 0, prr.lastAgeMs == null ? "" : Math.round(prr.lastAgeMs), prr.why ?? "", !kr.why && !prr.why ? 1 : 0].join("\t"));
      if (h === "pG") ll.push({ pair_id: pi, league: pr.league, t_ms: T, bucket_minutes: LL.bucket / MIN, kalshi: kr.ll ?? null, polymarket: prr.ll ?? null });
    }
  }
  out.close();
  writeFileSync(FILES.leadlag, JSON.stringify({ note: "5-minute VWAPs (cents of the Kalshi 'yes' of Polymarket outcome 0, and of Polymarket outcome 0) in the 6 h before T for each matched game at G; index 0 is [T-6h, T-6h+5min). Prices only.", pairs: ll }));
}

// drop counts and medians
const kT = kPass.tradeCounts, pT = pPass.tradeCounts;
writeFileSync(FILES.drops, JSON.stringify({
  note: "Counts only. Market-level: excluded (entry 1 exclusions), noAnchor (anchors.mjs drop reasons), noTrades. Slot-level per horizon: reasons from cells.mjs ineligibleReason plus 'no fill in window'. 'void' (result not yes/no; Polymarket not resolved) is a result and is counted in stage B, not here.",
  kalshi: { tickerMap: kPass.map, trades: kT, scheduledCategoryAnchorDiffersFromClose: kPass.scheduled, categories: DROPS.kalshi },
  polymarket: { trades: pT, gateInputMarkets: pPass.gateMarkets, categories: DROPS.polymarket },
  matchedQuestions: PAIR_DROPS,
}, null, 1));
writeFileSync(FILES.medians, JSON.stringify({ rule: "per exchange x category: the median New York anchor date of the eligible snapshot rows (all horizons), lower median; DISCOVER = anchor date before it, CONFIRM = from it on", ...MEDIANS }, null, 1));

// manifest: sha256 and row count of every snapshot file
const countRows = (p) => { if (p.endsWith(".json")) { const j = JSON.parse(readFileSync(p, "utf8")); return Array.isArray(j.pairs) ? j.pairs.length : Object.keys(j).length; } const b = readFileSync(p); let n = 0; for (let i = 0; i < b.length; i++) if (b[i] === 10) n++; return n - 1; };
const manifest = { stage: "A", written: new Date().toISOString(), frozenFilesVerified: true, blockTable: TABLE_PATH.replace(REPO, ""), files: {} };
for (const [k, p] of Object.entries(FILES)) manifest.files[p.replace(REPO, "")] = { sha256: sha256File(p), rows: countRows(p), bytes: statSync(p).size };
writeFileSync(OUT + "snapshot-manifest.json", JSON.stringify(manifest, null, 1));

// ---------------------------------------------------------------- print the counts
const sumObj = (o) => Object.values(o ?? {}).reduce((a, b) => a + b, 0);
console.log("\n=== KALSHI ===");
console.log("ticker map:", JSON.stringify(kPass.map));
console.log("UNMAPPED TRADES:", kPass.map.rebuilt ? kPass.map.unmappedTradesAfterRebuild : kPass.map.unmappedTrades, "(must be 0)");
console.log("trades:", JSON.stringify(kT));
console.log("scheduled-category markets whose anchor differs from close_time:", kPass.scheduled.anchorDiffersFromClose, "of", kPass.scheduled.anchored);
for (const ex of ["kalshi", "polymarket"]) {
  if (ex === "polymarket") { console.log("\n=== POLYMARKET ==="); console.log("trades:", JSON.stringify({ ...pT, byCategoryExcludedRows: undefined })); console.log("gate-input markets (>= 5 fills in 48 h before the last fill):", pPass.gateMarkets); }
  console.log(`${"category".padEnd(48)} ${"markets".padStart(8)} ${"excl".padStart(7)} ${"noAnch".padStart(7)} ${"anchd".padStart(7)} ${"qDate".padStart(6)} ${"noTrd".padStart(7)}  eligible rows by horizon | slot drops`);
  for (const [cat, c] of Object.entries(DROPS[ex]).sort()) {
    const sd = {}; for (const o of Object.values(c.slots)) for (const [r, n] of Object.entries(o)) bump(sd, r.replace(/: .*/, "").replace("thin window", "thin"), n);
    console.log(`${cat.slice(0, 48).padEnd(48)} ${String(c.markets).padStart(8)} ${String(sumObj(c.excluded)).padStart(7)} ${String(sumObj(c.noAnchor)).padStart(7)} ${String(c.anchored).padStart(7)} ${String(c.questionDateUsed).padStart(6)} ${String(c.noTrades).padStart(7)}  ${JSON.stringify(c.eligible)} | ${JSON.stringify(sd)}`);
  }
}
console.log("\n=== MATCHED QUESTIONS ===");
console.log(JSON.stringify(PAIR_DROPS));
console.log("\n=== SNAPSHOT FILES (sha256, rows) ===");
for (const [p, v] of Object.entries(manifest.files)) console.log(v.sha256, String(v.rows).padStart(9), p);

// ==================================================================================== INTEGRITY GATE
// Runs only now, after the manifest is written. It reads Polymarket `closed` and `outcome_prices`
// (the first outcome read of this stage), exactly as F11 / cells.mjs INTEGRITY define it, and
// writes only aggregate shares.
{
  const gateIn = new Map(JSON.parse(readFileSync(OUT + "polymarket-gate-input.json", "utf8")));
  const idIdx = new Map(P.id.map((id, i) => [id, i]));
  const res = { overall: { markets: 0, winnerAt90: 0, loserAt90: 0 }, byTopCategory: {} };
  for (const f of pMarketFiles) {
    const rows = await parquetReadObjects({ file: await asyncBufferFromFile(POLY + "markets/" + f), compressors, columns: ["id", "closed", "outcome_prices"] });
    for (const r of rows) {
      const v = gateIn.get(String(r.id)); if (v === undefined) continue;
      if (r.closed !== true) continue;
      let op = []; try { op = JSON.parse(r.outcome_prices || "[]").map(Number); } catch { continue; }
      if (op.length !== 2 || op.filter((x) => x === 1).length !== 1 || op.filter((x) => x === 0).length !== 1) continue;
      const winnerK = op[0] === 1 ? 0 : 1;
      const wp = winnerK === 0 ? v : 100 - v, lp = 100 - wp;
      const top = P.top[idIdx.get(String(r.id))];
      const T = (res.byTopCategory[top] ??= { markets: 0, winnerAt90: 0, loserAt90: 0 });
      for (const o of [res.overall, T]) { o.markets++; if (wp >= 100 * INTEGRITY.winnerMin) o.winnerAt90++; if (lp >= 100 * INTEGRITY.loserMax) o.loserAt90++; }
    }
  }
  const share = (o) => ({ ...o, winnerShare: o.markets ? +(o.winnerAt90 / o.markets).toFixed(4) : null, loserShare: o.markets ? +(o.loserAt90 / o.markets).toFixed(4) : null });
  res.overall = share(res.overall);
  res.overall.pass = res.overall.winnerShare >= INTEGRITY.winnerShare && res.overall.loserShare <= INTEGRITY.loserShare;
  for (const [k, o] of Object.entries(res.byTopCategory)) { const s = share(o); s.pass = s.winnerShare >= INTEGRITY.winnerSharePerCategory; res.byTopCategory[k] = s; }
  res.rule = INTEGRITY; res.note = "Resolved = closed and outcome_prices exactly one 1 and one 0. Markets: 2 outcomes, non-null end_date, not anchored after 2025-12-19, with >= 5 fills in the 48 h before their last fill (the last fill itself not counted). Price = VWAP of the last 10 fills (outcome-0 cents, token weights), turned to the labelled winner's side. Per-category pass uses the winner share only (cells.mjs winnerSharePerCategory); the loser rule is applied overall.";
  writeFileSync(OUT + "integrity-gate.json", JSON.stringify(res, null, 1));
  console.log("\n=== POLYMARKET INTEGRITY GATE (after the snapshot hashes) ===");
  console.log("overall:", JSON.stringify(res.overall));
  for (const [k, o] of Object.entries(res.byTopCategory).sort()) console.log(`${k.padEnd(40)} markets ${String(o.markets).padStart(7)} winner>=0.90 ${o.winnerShare} loser>=0.90 ${o.loserShare} ${o.pass ? "PASS" : "FAIL (not scored)"}`);
}
log("done");
