// Register entry 2026-12-07-catalyst-range-coverage (research/register.json): does the site's weekly stock range
// (the EWMA-T recipe of 2026-12-02-stock-weekly-ranges) hold less often in weeks with an earnings reaction, and does
// widening that week's band by the stock's own median earnings move restore the stated 80%?
//
// OFFLINE. Reads only the pinned files in data/cache: the 44 US single-stock levels-yahoo files (sha256 against
// levels-manifest.json) and Nasdaq's earnings calendar archived by the 2026-12-02 earnings-week test
// (data/cache/earnings-swing-nasdaq/<day>.json). No network. Writes src/lib/catalyst-range-results.ts.
// The arithmetic that decides (gate, event weeks, repair, clustered coverage, the rule) is in
// scripts/catalyst-range-lib.mjs, tested with fixtures in scripts/catalyst-range.test.mjs.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import * as L from "./stock-ranges-lib.mjs";
import * as C from "./catalyst-range-lib.mjs";

const REGISTER_ID = "2026-12-07-catalyst-range-coverage";
const NAMES = ["AAPL", "AIG", "AMGN", "AMZN", "AXP", "BA", "BAC", "C", "CAT", "CRM", "CSCO", "CVX", "DD", "DIS", "GE", "GS", "HD", "HON", "HPQ", "HWM", "IBM", "INTC", "JNJ", "JPM", "KO", "MCD", "MDLZ", "MMM", "MO", "MRK", "MSFT", "NKE", "NVDA", "PFE", "PG", "RTX", "SHW", "T", "TRV", "UNH", "V", "VZ", "WMT", "XOM"];
const FIRST_WEEK = L.dayOf("2009-01-05");
const LAST_DAY = L.dayOf("2026-11-29");
const log = (...a) => console.log(...a);
const pct = (x) => (x == null ? "–" : (100 * x).toFixed(2));

// ---------------- Step 1. files ----------------
const fileOf = (t) => `levels-yahoo-${t}.json`;
const hashes = L.verifyHashes("levels-manifest.json", NAMES.map(fileOf));
const dir = L.CACHE + "earnings-swing-nasdaq/";
if (!existsSync(dir)) throw new Error("STOP: data/cache/earnings-swing-nasdaq is missing.");
const dayFiles = readdirSync(dir).filter((f) => /^\d{4}-\d{2}-\d{2}\.json$/.test(f)).sort();
log(`Step 1. ${Object.keys(hashes).length} price files verified; ${dayFiles.length} archived calendar days ${dayFiles[0]}..${dayFiles[dayFiles.length - 1]}.`);

// ---------------- Step 2. series (removal rules (1) and (2) of 2026-12-02-stock-weekly-ranges) ----------------
const isInt = (x) => Math.abs(x - Math.round(x)) < 1e-9;
const stocks = NAMES.map((t) => {
  const y = L.loadYahoo(fileOf(t));
  const raw = JSON.parse(readFileSync(L.CACHE + fileOf(t), "utf8")).chart.result[0];
  const off = raw.meta.gmtoffset ?? 0;
  const vol = new Map();
  raw.timestamp.forEach((ts, k) => {
    const v = raw.indicators.quote[0].volume?.[k];
    if (v != null && v > 0) vol.set(new Date((ts + off) * 1000).toISOString().slice(0, 10), v);
  });
  const rows = y.rows;
  const byDate = new Map(rows.map((r, k) => [r.date, k]));
  const remove = new Map();
  for (const dv of y.dividends) {
    const k = byDate.get(dv.date);
    if (k == null || k === 0) continue;
    if (dv.amount / rows[k - 1].close >= 0.03) remove.set(dv.date, "(1) dividend of 3% or more");
  }
  for (const sp of y.splits) {
    const r = sp.num / sp.den;
    if (isInt(r) || isInt(1 / r)) continue;
    if (byDate.has(sp.date)) remove.set(sp.date, "(2) fractional split");
  }
  const s = L.buildSeries(t, rows.map((r) => ({ date: r.date, price: r.close, close: r.close })), { remove });
  s.rows = rows;
  s.volume = rows.map((r) => vol.get(r.date) ?? null);
  return s;
});
log(`Step 2. ${stocks.length} series built.`);

// ---------------- Step 3. events and the date gate (no range is computed here) ----------------
const want = new Set(NAMES);
const listings = [];
for (const f of dayFiles) {
  const j = JSON.parse(readFileSync(dir + f, "utf8"));
  for (const r of j.rows ?? []) if (want.has(r.symbol)) listings.push({ symbol: r.symbol, date: j.date ?? f.slice(0, 10), time: r.time ?? "time-not-supplied" });
}
const gated = C.gateEvents(listings, Object.fromEntries(stocks.map((s) => [s.id, { dates: s.rows.map((r) => r.date), close: s.rows.map((r) => r.close), volume: s.volume }])));
log(`Step 3. ${gated.counts.listed} listings of the 44 names; confirmed ${gated.counts.confirmed}; dropped: repeated within 20 days ${gated.counts.repeated}, volume under 1.5x ${gated.counts.lowVolume}, no price row ${gated.counts.noRow}, no volume ${gated.counts.noVolume}.`);

// ---------------- Step 4. ranges ----------------
const skel = L.skeleton(stocks, (j, s, g) => (g.key >= FIRST_WEEK && g.key + 6 <= LAST_DAY ? "all" : null), (j, s, g, t) => (t + 1 < 750 ? "fewerThan750Returns" : null));
const V = stocks.map((s) => L.ewma(s.ret));
const G = stocks.map((s) => L.regimes(s.ret));
const YEARS = Array.from({ length: 2026 - 2009 + 1 }, (_, k) => 2009 + k);
const tables = L.quantTables(stocks.map((s, j) => L.zBuckets(s, V[j], G[j], 3)), YEARS, 3, 500, null);
const { recs, skipped } = L.records(stocks, skel.sk, V, G, G, tables);
log(`Step 4. ${recs.length} stock-weeks with a range; not scored: ${JSON.stringify(skel.skipped)} ${JSON.stringify(skipped)}.`);

// ---------------- Step 5. classify and score ----------------
// records() keeps the week's key and origin but not its rows; the week's rows come from the series' own week list.
const weekRows = stocks.map((s) => new Map(s.weeks.map((g) => [g.key, g])));
const weeks = recs.map((r) => {
  const s = stocks[r.j];
  const g = weekRows[r.j].get(r.key);
  if (!g) throw new Error(`STOP: week ${r.key} of ${s.id} not found.`);
  return { symbol: s.id, key: r.key, origin: s.dates[r.t], dates: s.dates.slice(g.start, g.end + 1), R: r.R, sd: r.sd, q: r.q };
});
if (weeks.some((w) => !w.dates.length)) throw new Error("STOP: a scored week has no sessions.");
const out = C.score(weeks, gated);
log(`Step 5. event weeks ${out.groups.event.n}, clean ${out.groups.clean.n}, dropped for an unconfirmed listing ${out.droppedWeeks}.`);
log(`  80% held: clean ${pct(out.groups.clean.cov80)}, event ${pct(out.groups.event.cov80)} -> gap ${out.gap.points.toFixed(2)} pts, t ${out.gap.t.toFixed(2)}; repaired event ${pct(out.groups.repaired.cov80)}.`);
for (const h of out.halves) log(`  half ${h.label}: gap ${h.gap.points.toFixed(2)} (t ${h.gap.t.toFixed(2)}), repaired ${pct(h.repaired80)}.`);
log(`  placebo (+10 sessions): gap ${out.placebo.points.toFixed(2)} (t ${out.placebo.t.toFixed(2)}, ${out.placebo.n} weeks).`);
log(`  reported only, no gate: event coverage ${pct(out.ungated.cov80)} over ${out.ungated.n} weeks.`);
log(`VERDICT: ${out.verdict}. ${out.headline}`);

const data = {
  generatedAt: new Date().toISOString(),
  registerId: REGISTER_ID,
  registered: "2026-12-06",
  verdict: out.verdict,
  pass: out.verdict === "PASS",
  headline: out.headline,
  gate: gated.counts,
  gatePerName: gated.perName,
  weeks: { scored: recs.length, event: out.groups.event.n, clean: out.groups.clean.n, droppedForUnconfirmed: out.droppedWeeks, from: "2009-01-05", to: "2026-11-29" },
  coverage: out.groups,
  gap: out.gap,
  halves: out.halves,
  placebo: out.placebo,
  ungated: out.ungated,
  medianMoveByName: out.medianMoveByName,
  meanWidthMultiplier: out.meanWidthMultiplier,
  rule: out.rule,
  reviewNotes: [
    "Run log, 2026-12-06: the first run scored 0 earnings weeks because the script read each week's rows from fields records() does not keep (a code fault, not a rule); it was fixed to take the rows from the series' own week list and run again. No threshold, gate or rule was changed between the two runs.",
    "What a part pass means here: weeks with an earnings reaction break the weekly range far more often than other weeks, in both halves, and the shifted-date placebo is clear. The registered widening (the stock's own median earnings move added in quadrature) helps but leaves coverage short of 80%, so no widened band is shown; any other widening is a new entry.",
  ],
  caveats: [
    "44 very large US companies that survived to 2026; the result says nothing yet about small or cheap stocks.",
    "The dates are the archive's after-the-fact report dates, not what a trader could see before the week; companies usually confirm 2 to 4 weeks ahead.",
    "The volume gate can favour bigger reactions; the coverage with no gate is reported beside it.",
  ],
  sources: { prices: "data/cache/levels-yahoo-<T>.json (sha256 in levels-manifest.json)", dates: "data/cache/earnings-swing-nasdaq (api.nasdaq.com/api/calendar/earnings, archived 2026-12-02)" },
};
const bytes = L.writeTs(L.ROOT + "src/lib/catalyst-range-results.ts", "backtest-catalyst-range.mjs", "CatalystRangeResults", "catalystRangeResults", data, `Results of register entry ${REGISTER_ID}. Coverage of the weekly stock range in earnings weeks, and a widening repair.`);
log(`Wrote src/lib/catalyst-range-results.ts (${bytes} bytes).`);
