// The two "must also report" items of the Bollinger squeeze tests that scripts/backtest-bb-squeeze.mjs does not compute
// (research/bbsqueeze-stage-b-handoff.md item 4): the share of squeezes by sector (expansion entry) and the share of
// break-up trades with an earnings date inside the hold (direction entry). Reported, never judged: nothing here feeds
// a verdict. Same cache, same parser and the same scorer functions as the scoring run (imported, never copied).
// Meant for the models6 GitHub Actions job, not the builders' Mac:
//
//   BB_CACHE=<dir> node --max-old-space-size=6144 --experimental-strip-types scripts/models6-bb-report.mjs <out.json>
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { parseYahooBars } from "../src/lib/breakout-rules.ts";
import { sma } from "../src/lib/indicators.ts";
import { CUTOFF, DEV_END, HELD_START, HOLD, breakupTrades, prepare } from "../src/lib/bb-squeeze-tests.ts";
import { cheapUniverse } from "../src/lib/cheap-universe-data.ts";

const at = (p) => fileURLToPath(new URL(p, import.meta.url));
const CACHE = (process.env.BB_CACHE ?? at("../data/cache")).replace(/\/?$/, "/");
const OUT = process.argv[2] ?? "bb-squeeze-report.json";

const sectorOf = new Map(cheapUniverse.markets.map((m) => [m.s, m.sec || "Other"]));
const spyBars = parseYahooBars(JSON.parse(readFileSync(`${CACHE}exploder/yahoo-SPY.json`, "utf8")), "equity", CUTOFF);
const spy = new Map(spyBars.days.map((d, i) => [d, spyBars.close[i]]));
const s200 = sma(spyBars.close, 200);
const spy200 = new Map(spyBars.days.map((d, i) => [d, s200[i] == null ? null : spyBars.close[i] > s200[i]]).filter((x) => x[1] != null));

// Earnings dates by symbol from the saved Nasdaq calendar (one file per session; a missing day is simply unknown).
const calDir = `${CACHE}earnings-swing-nasdaq/`;
const reports = new Map();
let calDays = 0;
if (existsSync(calDir)) {
  for (const f of readdirSync(calDir).filter((x) => /^\d{4}-\d{2}-\d{2}\.json$/.test(x))) {
    const day = f.slice(0, 10);
    if (day < "2021-01-01") continue;
    let j = null;
    try {
      j = JSON.parse(readFileSync(calDir + f, "utf8"));
    } catch {
      continue;
    }
    calDays++;
    for (const r of j?.rows ?? []) {
      if (!r?.symbol) continue;
      const list = reports.get(r.symbol) ?? [];
      list.push(day);
      reports.set(r.symbol, list);
    }
  }
}
const hasReport = (s, from, to) => (reports.get(s) ?? []).some((d) => d >= from && d <= to);
const splitOf = (day) => (day <= DEV_END ? "dev" : day >= HELD_START ? "held" : null);

const squeezeBySector = { dev: {}, held: {} };
const eligibleBySector = { dev: {}, held: {} };
const earn = { dev: { trades: 0, withReport: 0, covered: 0 }, held: { trades: 0, withReport: 0, covered: 0 } };
const files = readdirSync(CACHE).filter((f) => /^cheap-stocks-yahoo-.+\.json$/.test(f)).sort();
for (const f of files) {
  const s = f.slice("cheap-stocks-yahoo-".length, -".json".length);
  let bars = null;
  try {
    bars = parseYahooBars(JSON.parse(readFileSync(CACHE + f, "utf8")), "equity", CUTOFF);
  } catch {
    bars = null;
  }
  if (!bars || bars.days.length < 271) continue;
  const p = prepare(s, bars);
  const sec = sectorOf.get(s) ?? "Other";
  for (let i = 0; i < p.days.length; i++) {
    const sp = splitOf(p.days[i]);
    if (!sp || !p.eligible[i] || p.pct[i] == null) continue;
    eligibleBySector[sp][sec] = (eligibleBySector[sp][sec] ?? 0) + 1;
    if (p.pct[i] <= 0.2) squeezeBySector[sp][sec] = (squeezeBySector[sp][sec] ?? 0) + 1;
  }
  for (const t of breakupTrades(p, spy, spy200, HOLD)) {
    if (!t.filtered) continue;
    const sp = splitOf(t.day);
    if (!sp) continue;
    earn[sp].trades++;
    if (reports.has(s)) earn[sp].covered++;
    if (hasReport(s, t.entryDay, t.exitDay)) earn[sp].withReport++;
  }
}
const shares = (num, den) => Object.fromEntries(Object.keys(den).sort().map((k) => [k, { squeezes: num[k] ?? 0, eligible: den[k], share: den[k] ? Math.round(((num[k] ?? 0) / den[k]) * 1e4) / 1e4 : null }]));
const out = {
  note: "Reported, not judged (mustAlsoReport of 2026-12-14-bb-squeeze-expansion-history and -direction-history).",
  squeezesBySector: { dev: shares(squeezeBySector.dev, eligibleBySector.dev), held: shares(squeezeBySector.held, eligibleBySector.held) },
  earningsInsideHold: {
    calendarDays: calDays,
    hold: HOLD,
    dev: { ...earn.dev, share: earn.dev.trades ? Math.round((earn.dev.withReport / earn.dev.trades) * 1e4) / 1e4 : null },
    held: { ...earn.held, share: earn.held.trades ? Math.round((earn.held.withReport / earn.held.trades) * 1e4) / 1e4 : null },
    caveat: "A trade counts as having a report inside its hold when the saved Nasdaq calendar lists the symbol on a day from entry to exit; days the calendar was not saved count as no report, so the share is a floor.",
  },
};
writeFileSync(OUT, JSON.stringify(out, null, 1));
console.log(JSON.stringify(out.earningsInsideHold));
