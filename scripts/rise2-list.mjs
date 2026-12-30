// rise2 item a: the third version of the list of big rises (2026-12-30-rise2-big-rises-list-v3), from the parts
// scripts/rise1-fetch.mjs kept and the Yahoo files kept from earlier rounds. No request is made. The lists go to a
// folder outside the repository; only counts go where the last argument says. One part is in memory at a time.
//   node --max-old-space-size=2600 --experimental-strip-types scripts/rise2-list.mjs <closes dir> <yahoo cache dir> <list dir> <counts.json>
//   ... scripts/rise2-list.mjs same <closes dir>     makes version 1 again through the changed program: prints its hashes
import { createHash } from "node:crypto";
import { appendFileSync, closeSync, existsSync, mkdirSync, openSync, readFileSync, readdirSync, readSync, writeFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { fileURLToPath } from "node:url";
import { doubtsOf, fromExport, laterSplits, sessionNumber } from "../src/lib/rise/bars.ts";
import * as H from "../src/lib/rise/holders.ts";
import * as R from "../src/lib/rise/rises.ts";
import { sampleKey } from "../src/lib/tiingo-research.ts";
import { siteStocks } from "./rise1-list.mjs";

export const SPAN = ["2011-12-27", "2026-12-24"];
export const HAND_SEED = "rise2 v3 hand check 2026-12-30";
/** The files were read on 2026-12-02 before the close. */
export const LAST_KEPT = "2026-12-01";
const dayOf = (n) => new Date(n * 86_400_000).toISOString().slice(0, 10);

/** The kept parts one symbol at a time, US listings of the site's lists only (and SPY). */
export function* symbols(dir, known, hash = null) {
  const seen = new Set();
  for (const f of readdirSync(dir).filter((x) => /^c5-\d+\.json\.gz$/.test(x)).sort()) {
    const buf = readFileSync(`${dir}/${f}`);
    hash?.update(buf);
    for (const x of JSON.parse(gunzipSync(buf).toString("utf8")).symbols) {
      if (x.s !== "SPY" && (x.foreign || x.src !== "ms" || !known.has(x.s))) continue;
      if (seen.has(x.s)) continue;
      seen.add(x.s);
      yield x;
    }
  }
}

/** What the kept Yahoo files say of a ticker: the first trade day, and the closes of the longest file. */
export function yahooKept(cache, symbol) {
  const q = symbol.replace(/\./g, "-");
  let first = null, best = new Map();
  for (const name of [`entry-oc-yahoo-${q}`, `levels-yahoo-${q}`, `cheap-stocks-yahoo-${q}`, `entry-spread-yahoo-${q}`]) {
    const path = `${cache}/${name}.json`;
    if (!existsSync(path)) continue;
    let r;
    try { r = JSON.parse(readFileSync(path, "utf8")).chart.result[0]; } catch { continue; }
    if (!r?.meta || String(r.meta.symbol).toUpperCase() !== q) continue;
    const off = r.meta.gmtoffset ?? 0, day = (t) => new Date((t + off) * 1000).toISOString().slice(0, 10);
    if (first == null && r.meta.firstTradeDate != null) first = day(r.meta.firstTradeDate);
    const c = r.indicators?.quote?.[0]?.close ?? [];
    if ((r.timestamp?.length ?? 0) > best.size) { best = new Map(); r.timestamp.forEach((t, i) => { if (c[i] > 0 && day(t) <= LAST_KEPT) best.set(day(t), c[i]); }); }
  }
  return first == null && !best.size ? null : { first, close: best };
}

/** One stored series as version 2 reads it: closes as before, the price then with a split stored twice counted once. */
export function seriesOf(x) {
  const b = fromExport(x), no = b.d.map(sessionNumber), at = new Map(x.d.map((n, i) => [dayOf(n), i]));
  // factors on days that are no session move to the next kept day, as in the first reader's later-splits product
  const all = x.d.map((n) => sessionNumber(dayOf(n))), sf = H.splitsOnce(all, x.sf ?? x.d.map(() => 1)), later = laterSplits(sf);
  return { ...b, no, traded: b.d.map((d, i) => Number((b.c[i] * later[at.get(d)]).toPrecision(7))), splits: x.d.map((n, i) => ({ day: dayOf(n), factor: x.sf?.[i] ?? 1 })).filter((z) => z.factor !== 1), twice: (x.sf ?? []).some((f, i) => f !== 1 && sf[i] === 1) };
}

/** A series without the days whose prices are not its own; its doubts are worked out again. */
export function without(s, days) {
  const drop = new Set(days), keep = s.d.flatMap((_, i) => (drop.has(i) ? [] : [i])), pick = (a) => keep.map((i) => a[i]);
  const o = { ...s, d: pick(s.d), no: pick(s.no), c: pick(s.c), traded: pick(s.traded), vol: pick(s.vol) };
  return { ...o, doubts: doubtsOf(o.d, o.c, o.vol, s.splits, sessionNumber) };
}

/** Listings cut into stretches, each laid on the trading days as its own stock. */
export function build(dir, cache, days, log = console.log) {
  const known = siteStocks(), at = new Map(days.map((d, i) => [d, i])), hash = createHash("sha256");
  // first pass: SPY, and the gaps many listings share
  let spy = null, listings = 0;
  const outage = H.outages((function* () {
    for (const x of symbols(dir, known)) {
      const f = fromExport(x);
      if (x.s === "SPY") spy = new Map(f.d.map((d, i) => [d, f.c[i]]));
      else { listings++; yield { d: f.d, no: f.d.map(sessionNumber), c: f.c }; }
    }
  })());
  log(`${listings} listings; ${outage.size} gaps shared by ${H.HOLD.outage} or more: ${[...outage].join(", ")}`);
  const x2 = R.laid(days), info = [], cuts = [], gaps = [], refused = [], missing = {}, runs = {}, living = new Int32Array(days.length), present = new Int32Array(days.length);
  const no0 = sessionNumber(days[0]);
  let noFile = 0, twice = 0;
  for (const x of symbols(dir, known, hash)) {
    if (x.s === "SPY") continue;
    const y = yahooKept(cache, x.s), whole = seriesOf(x), wrong = y ? H.otherPrices(whole, y.close) : null, s = wrong?.between ? without(whole, wrong.days) : whole;
    if (wrong?.between) refused.push({ s: x.s, days: wrong.days.length, from: whole.d[wrong.days[0]], to: whole.d[wrong.last] });
    if (!y) noFile++;
    if (s.twice) twice++;
    const cut = H.cutsOf(s, y, outage), parts = H.stretchesOf(s.d.length, cut), kinds = H.gapKinds(s, y, outage, cut, days);
    for (const c of cut) cuts.push({ s: x.s, day: s.d[c.at], last: s.d[c.at - 1], missing: s.no[c.at] - s.no[c.at - 1] - 1, why: c.why, before: c.before, first: y?.first ?? null });
    for (const g of kinds) gaps.push({ s: x.s, ...g });
    parts.forEach((p) => {
      const d = s.d.slice(p.from, p.to), doubts = s.doubts.filter((z) => z.day > d[0] && z.day <= d.at(-1));
      const last = p.to === s.d.length;
      R.lay(x2, at, { s: last ? x.s : `${x.s}~${d.at(-1)}`, sector: p.holder === "today" ? known.get(x.s) : null, d, c: s.c.slice(p.from, p.to), traded: s.traded.slice(p.from, p.to), vol: s.vol.slice(p.from, p.to), doubts });
      info.push({ s: x.s, holder: p.holder, from: d[0], to: d.at(-1) });
      for (let i = p.from; i < p.to; i++) {
        const k = s.no[i] - no0;
        if (k >= 0 && k < days.length) { living[k]++; present[k]++; }
        if (i === p.from) continue;
        const g = s.no[i] - s.no[i - 1] - 1;
        if (!g) continue;
        const b = g < 10 ? "1-9" : g < 60 ? "10-59" : "60+";
        runs[b] = (runs[b] ?? 0) + 1;
        for (let q = s.no[i - 1] + 1; q < s.no[i]; q++) { const j = q - no0; if (j < 0 || j >= days.length) continue; living[j]++; const yr = (missing[days[j].slice(0, 4)] ??= {}); yr[b] = (yr[b] ?? 0) + 1; }
      }
    });
  }
  return { x: x2, info, cuts, gaps, refused, missing, runs, spy, outage: [...outage], noFile, twice, listings, thin: days.filter((_, k) => living[k] && present[k] * 2 < living[k]), living, present, hash: hash.digest("hex") };
}

const closeMemo = new Map();
/** Only the closes, the last few hundred tickers kept: the rises come by day, not by ticker. */
function yahooClose(cache, s) {
  if (!closeMemo.has(s)) { if (closeMemo.size > 4200) closeMemo.clear(); closeMemo.set(s, compact(yahooKept(cache, s)?.close ?? new Map())); }
  return closeMemo.get(s);
}
/** Day numbers and closes in typed arrays, read like a map. */
function compact(m) {
  const d = Int32Array.from(m.keys(), (x) => Date.parse(`${x}T00:00:00Z`) / 86_400_000), c = Float64Array.from(m.values());
  const at = (day) => { const n = Date.parse(`${day}T00:00:00Z`) / 86_400_000; let lo = 0, hi = d.length - 1; while (lo <= hi) { const k = (lo + hi) >> 1; if (d[k] === n) return k; if (d[k] < n) lo = k + 1; else hi = k - 1; } return -1; };
  return { get: (day) => { const k = at(day); return k < 0 ? undefined : c[k]; }, has: (day) => at(day) >= 0 };
}

/** What a missing trading day does to a rise. */
export function marks(have, a, t) { const inside = t - a - 1 - (have[t] - have[a + 1]); return { missing: inside, late: t - a > 1 && have[t] - have[t - 1] === 0 }; }

function files(listDir, sets) {
  const out = {};
  for (const [name, rows] of sets) {
    const text = rows.length ? `${rows.map((y) => JSON.stringify(y)).join("\n")}\n` : "";
    writeFileSync(`${listDir}/${name}.jsonl`, text);
    out[name] = { rows: rows.length, sha256: createHash("sha256").update(text).digest("hex") };
  }
  return out;
}

/** Today's companies on the calendar, for the later scripts: closes in full, price then and dollar volume in short. */
function keepBoard(listDir, days, spy, b) {
  const on = b.info.flatMap((z, i) => (z.holder === "today" ? [i] : [])), path = `${listDir}/board.bin`;
  writeFileSync(path, "");
  for (const [k, T] of [["C", Float64Array], ["P", Float32Array], ["D", Float32Array]]) for (const i of on) { const a = T.from(b.x[k][i]); appendFileSync(path, new Uint8Array(a.buffer)); }
  writeFileSync(`${listDir}/board.json`, JSON.stringify({ days, spy: spy.map((x) => (x > 0 ? x : null)), syms: on.map((i) => b.info[i].s), sector: on.map((i) => b.x.who[i].sector), from: on.map((i) => b.info[i].from) }));
}
/** The kept board, read back a row at a time. */
export function readBoard(listDir) {
  const j = JSON.parse(readFileSync(`${listDir}/board.json`, "utf8")), T = j.days.length, N = j.syms.length, f = openSync(`${listDir}/board.bin`, "r"), out = { ...j, spy: Float64Array.from(j.spy, (x) => x ?? Number.NaN), C: [], P: [], D: [], have: [] };
  let at = 0;
  for (const [k, A, w] of [["C", Float64Array, 8], ["P", Float32Array, 4], ["D", Float32Array, 4]]) for (let i = 0; i < N; i++) { const a = new A(T); readSync(f, new Uint8Array(a.buffer), 0, T * w, at); at += T * w; out[k].push(a); }
  closeSync(f);
  for (const c of out.C) { const h = new Int32Array(T + 1); for (let t = 0; t < T; t++) h[t + 1] = h[t] + (c[t] > 0 ? 1 : 0); out.have.push(h); }
  return out;
}

function main([dir, cache, listDir, countsFile]) {
  mkdirSync(listDir, { recursive: true });
  const days = H.tradingDays(...SPAN), b = build(dir, cache, days), y = yahooKept(cache, "SPY"), spy = H.spyOn(days, b.spy, y.close), at = new Map(days.map((d, i) => [d, i]));
  console.log(`${b.x.who.length} stretches of ${b.listings} listings, ${days.length} trading days; SPY filled ${spy.filled}, empty ${spy.empty}; thin ${b.thin}; ${Math.round(process.memoryUsage().rss / 1e6)} MB`);
  keepBoard(listDir, days, spy.c, b);
  // one day's rise or a few days': the line is reached between two stored days with 1 to 9 trading days missing between
  const blurred = { main: { today: 0, earlier: 0, "not settled": 0 }, small: { today: 0, earlier: 0, "not settled": 0 } }, blur = [];
  b.x.C.forEach((c, i) => {
    let p = -1;
    for (let t = 0; t < days.length; t++) {
      if (!(c[t] > 0)) continue;
      if (p >= 0 && t - p > 1 && t - p <= 10 && c[t] / c[p] / (spy.c[t] / spy.c[p]) - 1 >= R.LINE[1] && !R.touchesHeldBack(days[p], days[t]) && !b.x.who[i].doubts.some((z) => z.day === days[t])) {
        const list = b.x.P[i][p] >= R.START.price && b.x.D[i][p] >= R.START.dollars ? "main" : "small";
        blurred[list][b.info[i].holder]++;
        blur.push({ s: b.info[i].s, list, holder: b.info[i].holder, from: days[p], to: days[t], gain: c[t] / c[p] - 1 });
      }
      p = t;
    }
  });
  const r = R.risesIn({ d: days, c: spy.c }, b.x, console.log);
  const row = new Map(b.x.who.map((w, i) => [w.s, i])), thin = new Set(b.thin), sets = { main: {}, small: {} }, suspects = {};
  const finish = (z) => { const i = row.get(z.s), a = at.get(z.from), t = at.get(z.to); return { ...z, s: b.info[i].s, holder: b.info[i].holder, ...marks(b.x.have[i], a, t), thin: thin.has(z.from) || thin.has(z.to) }; };
  for (const list of ["main", "small"]) { sets[list] = Object.groupBy(r.rises[list].map(finish), (z) => z.holder); suspects[list] = Object.groupBy(r.suspects[list].map((z) => ({ ...z, s: b.info[row.get(z.s)].s, holder: b.info[row.get(z.s)].holder })), (z) => z.holder); }
  const apart = { main: {}, small: {} }, apartRows = [], covered = { main: {}, small: {} };
  for (const list of ["main", "small"]) for (const h of Object.keys(sets[list])) {
    const kept = [];
    for (const z of sets[list][h]) {
      const y = yahooClose(cache, z.s), both = y.has(z.from) && y.has(z.to);
      // an earlier company's prices are not in today's file
      if (h === "today" && both) covered[list][z.w] = (covered[list][z.w] ?? 0) + 1;
      if (h === "today" && H.growthApart(y, z.from, z.to, z.gain)) { apart[list][z.w] = (apart[list][z.w] ?? 0) + 1; apartRows.push({ list, ...z, second: y.get(z.to) / y.get(z.from) - 1 }); continue; }
      kept.push({ ...z, second: h === "today" && both });
    }
    sets[list][h] = kept;
  }
  const main = sets.main.today, hand = R.WINDOWS.flatMap((w) => main.filter((z) => z.w === w).map((z) => [sampleKey(`${z.s}|${z.w}|${z.to}`, HAND_SEED), z]).sort((p, q) => p[0] - q[0]).slice(0, 40).map((z) => z[1]));
  const f = files(listDir, [["main", main], ["main-earlier", sets.main.earlier ?? []], ["main-not-settled", sets.main["not settled"] ?? []], ["small", sets.small.today], ["small-earlier", sets.small.earlier ?? []], ["small-not-settled", sets.small["not settled"] ?? []], ["blurred", blur], ["hand-200", hand], ["second-disagrees", apartRows], ["refused", b.refused], ["suspects", ["main", "small"].flatMap((l) => Object.values(suspects[l]).flat().map((z) => ({ list: l, ...z })))], ["cuts", b.cuts], ["gaps", b.gaps], ["stretches", b.info]]);
  const perW = (rows, test = () => true) => Object.fromEntries(R.WINDOWS.map((w) => [w, (rows ?? []).filter((z) => z.w === w && test(z)).length]));
  const by = (key) => ({ main: R.tableBy(main, key), small: R.tableBy(sets.small.today, key) });
  const count = (rows, key) => rows.reduce((o, z) => { const k = key(z); o[k] = (o[k] ?? 0) + 1; return o; }, {});
  writeFileSync(countsFile, `${JSON.stringify({
    registerId: "2026-12-30-rise2-big-rises-list-v3", days: { from: days[0], to: days.at(-1), n: days.length }, listings: b.listings, stretches: count(b.info, (z) => z.holder), noYahooFile: b.noFile, dataSha256: b.hash,
    spy: { filled: spy.filled, empty: spy.empty }, thinDays: b.thin, splitStoredTwice: b.twice, outages: b.outage,
    cuts: { listings: new Set(b.cuts.map((z) => z.s)).size, byRule: count(b.cuts, (z) => `${z.why}: ${z.before}`) }, gapsLeft: count(b.gaps, (z) => z.kind), missingDays: b.missing, missingRuns: b.runs,
    found: r.counts, rises: Object.fromEntries(["main", "small"].map((l) => [l, Object.fromEntries(["today", "earlier", "not settled"].map((h) => [h, perW(sets[l][h])]))])),
    secondSource: { covered, disagrees: apart }, wrongInBetween: { listings: b.refused.length, days: b.refused.reduce((o, z) => o + z.days, 0) },
    suspects: Object.fromEntries(["main", "small"].map((l) => [l, Object.fromEntries(Object.entries(suspects[l]).map(([h, z]) => [h, perW(z)]))])),
    marked: { main: { missingInside: perW(main, (z) => z.missing > 0), late: perW(main, (z) => z.late), thin: perW(main, (z) => z.thin) }, small: { missingInside: perW(sets.small.today, (z) => z.missing > 0), late: perW(sets.small.today, (z) => z.late), thin: perW(sets.small.today, (z) => z.thin) } },
    oneToTenDays: blurred, stocksWithARise: perW(main) && Object.fromEntries(R.WINDOWS.map((w) => [w, new Set(main.filter((z) => z.w === w).map((z) => z.s)).size])),
    byYear: by((z) => z.to.slice(0, 4)), bySize: by((z) => R.sizeOf(z.dollars)), bySector: by((z) => z.sector ?? "not stated"), files: f,
  }, null, 1)}\n`);
}

/** Version 1 through the changed program: its two files must have the hashes research/rise/round1.md gives. */
function same([dir]) {
  const known = siteStocks();
  let spy = null;
  const list = [];
  for (const x of symbols(dir, known)) if (x.s === "SPY") spy = fromExport(x);
  const v = R.laid(spy.d), at = new Map(spy.d.map((d, i) => [d, i]));
  for (const x of symbols(dir, known)) if (x.s !== "SPY") list.push([x.s, v.who.length]), R.lay(v, at, { ...fromExport(x), s: x.s, sector: known.get(x.s) });
  // version 1 went through the stocks in order of their symbol
  const o = list.sort((p, q) => (p[0] < q[0] ? -1 : 1)).map((z) => z[1]), pick = (k) => o.map((i) => v[k][i]);
  const r = R.risesIn(spy, { days: v.days, C: pick("C"), P: pick("P"), D: pick("D"), have: pick("have"), who: pick("who") }, console.log);
  for (const l of ["main", "small"]) console.log(l, r.rises[l].length, createHash("sha256").update(`${r.rises[l].map((y) => JSON.stringify(y)).join("\n")}\n`).digest("hex"));
  console.log(`${Math.round(process.memoryUsage().rss / 1e6)} MB`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) { const a = process.argv.slice(2); if (a[0] === "same") same(a.slice(1)); else main(a); }
