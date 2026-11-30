// Scores the NFL prop model on settled contracts, and against the crowd.
//
//   npm run backtest:props
//
// For every settled rushing-yards, receiving-yards and receptions contract,
// the model's chance is worked out from the player's games before that one,
// then judged on the result. A recent sample is also priced from the
// exchange's own history about six hours before each contract closed (roughly
// two and a half hours before kickoff), for a head-to-head.
import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const at = (p) => new URL(p, import.meta.url).href;
const { nflSeason } = await import(at("../src/lib/nfl-season.ts"));
const { PROP_STATS, PROP_INFO, PROP_VARIANTS, statOf, parseProp, parsePropEvent, variantChance, defenseFactor, fitCalibration, recalibrate } = await import(at("../src/lib/props.ts"));
const { nameKey } = await import(at("../src/lib/odds.ts"));
const { brier, bandOf, PRICE_BANDS } = await import(at("../src/lib/events.ts"));

const K = "https://api.elections.kalshi.com/trade-api/v2";
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
async function get(url) {
  for (let attempt = 0; ; attempt++) {
    const res = await fetch(url, { headers: { Accept: "application/json", "User-Agent": "Mozilla/5.0 (compatible; PulseDesk/1.0)" }, signal: AbortSignal.timeout(30000) });
    if (res.status === 429 && attempt < 4) {
      await sleep(3000 * (attempt + 1));
      continue;
    }
    if (res.status === 429 || res.status === 403) throw new Error(`Refused (${res.status}). Stop and try again later.`);
    if (!res.ok) throw new Error(`${res.status} for ${url.slice(0, 90)}`);
    return res.json();
  }
}

// Every player's games in order, and which game he played on a given date.
const byName = new Map();
for (const game of [...nflSeason.games].sort((a, b) => a.week - b.week)) {
  for (const line of game.lines) {
    const key = nameKey(line.name);
    if (!byName.has(key)) byName.set(key, []);
    byName.get(key).push({ game, line });
  }
}
const dayGap = (a, b) => Math.abs(Date.parse(`${a}T00:00:00Z`) - Date.parse(`${b}T00:00:00Z`)) / 86400000;

const mean = (list) => (list.length ? list.reduce((a, b) => a + b, 0) / list.length : null);
const cases = [];
const factors = new Map();
let unmatched = 0;
let disagree = 0;
let checked = 0;
for (const stat of PROP_STATS) {
  let cursor = "";
  for (let page = 0; page < 14; page++) {
    const data = await get(`${K}/markets?series_ticker=${PROP_INFO[stat].series}&status=settled&limit=200${cursor ? `&cursor=${cursor}` : ""}`);
    await sleep(350);
    for (const m of data.markets ?? []) {
      if (m.result !== "yes" && m.result !== "no") continue;
      const prop = parseProp(m.yes_sub_title ?? m.title);
      const event = parsePropEvent(m.event_ticker);
      if (!prop || !event) continue;
      // A night game is dated the next day in UTC, so a day either side is allowed.
      const played = (byName.get(nameKey(prop.name)) ?? []).find((entry) => entry.game.date && dayGap(entry.game.date, event.day) <= 1);
      if (!played) {
        unmatched += 1;
        continue;
      }
      // The box score should settle the contract the same way the exchange did.
      checked += 1;
      if (statOf(played.line, stat) >= prop.threshold !== (m.result === "yes")) disagree += 1;
      const history = (byName.get(nameKey(prop.name)) ?? []).filter((entry) => entry.game.week < played.game.week).map((entry) => statOf(entry.line, stat));
      // The defense he faced, judged only on its games before this one.
      const facing = played.line.team === played.game.home ? played.game.away : played.game.home;
      const factorKey = `${stat}|${facing}|${played.game.week}`;
      if (!factors.has(factorKey)) factors.set(factorKey, defenseFactor(nflSeason.games, stat, facing, played.game.week));
      const by = Object.fromEntries(PROP_VARIANTS.map((variant) => [variant, variantChance(variant, history, prop.threshold, PROP_INFO[stat].cv, factors.get(factorKey))]));
      const ours = by.season;
      if (ours == null || PROP_VARIANTS.some((variant) => by[variant] == null)) continue;
      cases.push({ stat, by, ours, yes: m.result === "yes", ticker: m.ticker, series: PROP_INFO[stat].series, close: m.close_time, week: played.game.week });
    }
    cursor = data.cursor ?? "";
    if (!cursor) break;
  }
  process.stdout.write(".");
}

const summary = (list) => {
  const bands = PRICE_BANDS.map(() => ({ n: 0, yes: 0, sum: 0 }));
  for (const c of list) {
    const band = bands[bandOf(c.ours)];
    band.n += 1;
    band.sum += c.ours;
    if (c.yes) band.yes += 1;
  }
  const rate = mean(list.map((c) => (c.yes ? 1 : 0)));
  return {
    n: list.length,
    brier: mean(list.map((c) => brier(c.ours, c.yes))),
    // What you would score by quoting the overall yes-rate for every contract.
    flat: rate == null ? null : mean(list.map((c) => brier(rate, c.yes))),
    bands: bands.map((b, i) => ({ band: i, n: b.n, yes: b.yes, said: b.n ? b.sum / b.n : null })),
  };
};

// Which way of reading a player's history scores best? Each is corrected with a
// fit that leaves out the week being judged, so no variant is flattered by
// having seen its own answers.
const everyWeek = [...new Set(cases.map((c) => c.week))].sort((a, b) => a - b);
const variants = PROP_VARIANTS.map((variant) => {
  const fits = new Map(everyWeek.map((week) => [week, fitCalibration(cases.filter((c) => c.week !== week).map((c) => ({ p: c.by[variant], yes: c.yes })))]));
  return {
    id: variant,
    raw: mean(cases.map((c) => brier(c.by[variant], c.yes))),
    corrected: mean(cases.map((c) => brier(recalibrate(c.by[variant], fits.get(c.week)), c.yes))),
  };
});
// The plain season reading is kept unless another beats it by a margin worth
// having: a tie is not a reason to add a moving part.
const best = [...variants].sort((a, b) => a.corrected - b.corrected)[0];
const plain = variants.find((v) => v.id === "season");
const chosen = plain.corrected - best.corrected > 0.001 ? best.id : "season";
for (const c of cases) c.ours = c.by[chosen];

// The raw model is too sure of itself. A correction is learned on the earlier
// weeks and judged on the later ones it never saw; the one used live is then
// refitted on every week.
const weeksSeen = [...new Set(cases.map((c) => c.week))].sort((a, b) => a - b);
const split = weeksSeen[Math.floor(weeksSeen.length / 2)];
const early = cases.filter((c) => c.week < split);
const late = cases.filter((c) => c.week >= split);
const learned = fitCalibration(early.map((c) => ({ p: c.ours, yes: c.yes })));
const calibrationTest = {
  learnedOn: [weeksSeen[0], split - 1],
  testedOn: [split, weeksSeen.at(-1)],
  n: late.length,
  before: mean(late.map((c) => brier(c.ours, c.yes))),
  after: mean(late.map((c) => brier(recalibrate(c.ours, learned), c.yes))),
};
const calibration = fitCalibration(cases.map((c) => ({ p: c.ours, yes: c.yes })));
for (const c of cases) c.raw = c.ours;

// Head to head on the most recent contracts, priced before kickoff. The model
// here is corrected with a fit that leaves out the contract's own week.
const fitWithout = new Map(weeksSeen.map((week) => [week, fitCalibration(cases.filter((c) => c.week !== week).map((c) => ({ p: c.raw, yes: c.yes })))]));
const recent = [...cases].sort((a, b) => Date.parse(b.close) - Date.parse(a.close)).slice(0, 450);
const paired = [];
for (let i = 0; i < recent.length; i += 2) {
  await Promise.all(recent.slice(i, i + 2).map(async (c) => {
    const when = Math.floor(Date.parse(c.close) / 1000) - 6 * 3600;
    try {
      const data = await get(`${K}/series/${c.series}/markets/${c.ticker}/candlesticks?start_ts=${when - 6 * 3600}&end_ts=${when + 3600}&period_interval=60`);
      const candle = (data.candlesticks ?? []).filter((x) => x.end_period_ts <= when + 3600).at(-1);
      const bid = Number(candle?.yes_bid?.close_dollars);
      const ask = Number(candle?.yes_ask?.close_dollars);
      if (!Number.isFinite(bid) || !Number.isFinite(ask) || ask < bid || ask - bid > 0.1) return;
      paired.push({ ...c, crowd: (bid + ask) / 2 });
    } catch (error) {
      if (String(error.message).includes("Refused")) throw error;
    }
  }));
  await sleep(300);
}
for (const c of paired) c.fixed = recalibrate(c.raw, fitWithout.get(c.week));
const gaps = paired.map((c) => brier(c.fixed, c.yes) - brier(c.crowd, c.yes));
const gap = mean(gaps);
const gapSe = gaps.length > 1 ? Math.sqrt(gaps.reduce((a, b) => a + (b - gap) ** 2, 0) / (gaps.length - 1) / gaps.length) : null;
// Whether mixing the model into the crowd's price, or tempering that price, beats the crowd alone:
// learned on the earlier half of these contracts by kickoff, judged on the later half.
const { combineTest } = await import(new URL("../src/lib/combine.ts", import.meta.url).href);
const combine = combineTest(paired.map((c) => ({ crowd: c.crowd, ours: c.fixed, yes: c.yes, when: c.close })));

const results = {
  generatedAt: new Date().toISOString(),
  throughWeek: nflSeason.throughWeek,
  weeks: [Math.min(...cases.map((c) => c.week)), Math.max(...cases.map((c) => c.week))],
  all: summary(cases),
  byStat: Object.fromEntries(PROP_STATS.map((stat) => [stat, summary(cases.filter((c) => c.stat === stat))])),
  headToHead: { n: paired.length, crowd: mean(paired.map((c) => brier(c.crowd, c.yes))), raw: mean(paired.map((c) => brier(c.raw, c.yes))), ours: mean(paired.map((c) => brier(c.fixed, c.yes))), gap, gapSe },
  combine,
  calibration,
  calibrationTest,
  variants,
  variant: chosen,
  boxScoreAgreement: { checked, disagree },
  unmatched,
};

const header = `// Generated by \`npm run backtest:props\` (scripts/backtest-props.mjs). Do not edit by hand.
import type { CombineResult } from "./combine.ts";
type Scored = { n: number; brier: number | null; flat: number | null; bands: Array<{ band: number; n: number; yes: number; said: number | null }> };

export const propsResults: {
  generatedAt: string;
  throughWeek: number;
  weeks: number[];
  all: Scored;
  byStat: Record<string, Scored>;
  headToHead: { n: number; crowd: number | null; raw: number | null; ours: number | null; gap: number | null; gapSe: number | null };
  /** Whether mixing the model into the crowd's price, or tempering that price, beat the crowd alone on the later half of the recent contracts. */
  combine: CombineResult;
  /** The correction applied to the raw model on the live page. */
  calibration: { a: number; b: number };
  calibrationTest: { learnedOn: number[]; testedOn: number[]; n: number; before: number | null; after: number | null };
  /** Each way of reading a player's history, with its miss score before and after correction. */
  variants: Array<{ id: string; raw: number | null; corrected: number | null }>;
  /** The one in use: the lowest corrected miss score. */
  variant: string;
  boxScoreAgreement: { checked: number; disagree: number };
  unmatched: number;
} = `;
const target = fileURLToPath(new URL("../src/lib/props-results.ts", import.meta.url));
writeFileSync(target, `${header}${JSON.stringify(results)};\n`);

console.log(`\n\n${cases.length} settled prop contracts scored, weeks ${results.weeks.join(" to ")}. ${unmatched} skipped (player has no box-score line near that date).`);
console.log(`Box scores agree with the exchange's settlement on ${checked - disagree} of ${checked} (${((100 * (checked - disagree)) / Math.max(1, checked)).toFixed(1)}%).\n`);
for (const [label, s] of [["all", results.all], ...PROP_STATS.map((stat) => [stat, results.byStat[stat]])]) {
  console.log(`${String(label).padEnd(7)} n ${String(s.n).padStart(5)}  miss ${s.brier?.toFixed(4)}  (quoting the average rate: ${s.flat?.toFixed(4)})`);
}
console.log("\nWhen the model said...");
results.all.bands.forEach((b, i) => console.log(`  ${String(Math.round(PRICE_BANDS[i][0] * 100)).padStart(2)}-${String(Math.min(100, Math.round(PRICE_BANDS[i][1] * 100))).padEnd(3)}%  n ${String(b.n).padStart(5)}  said ${b.said == null ? " n/a" : (100 * b.said).toFixed(1).padStart(5) + "%"}  happened ${b.n ? ((100 * b.yes) / b.n).toFixed(1).padStart(5) + "%" : " n/a"}`));
console.log("\nWays of reading a player's history (miss score raw, then corrected leaving each week out):");
for (const v of variants) console.log(`  ${v.id.padEnd(16)} ${v.raw?.toFixed(4)}  ${v.corrected?.toFixed(4)}${v.id === chosen ? "  <- used" : ""}`);
console.log(`\nCorrection learned on weeks ${calibrationTest.learnedOn.join("-")}, judged on weeks ${calibrationTest.testedOn.join("-")} (${calibrationTest.n} contracts): miss ${calibrationTest.before?.toFixed(4)} before, ${calibrationTest.after?.toFixed(4)} after.`);
console.log(`Head to head on ${paired.length} recent contracts: crowd ${results.headToHead.crowd?.toFixed(4)}  raw model ${results.headToHead.raw?.toFixed(4)}  corrected ${results.headToHead.ours?.toFixed(4)}  gap ${gap?.toFixed(4)} ± ${gapSe?.toFixed(4)}`);
console.log(`Combining, learned on ${combine.learned} and judged on ${combine.judged}: crowd ${combine.crowd?.toFixed(4)}  ours ${combine.ours?.toFixed(4)} | mixing in ${Math.round(combine.mix.share * 100)}% of ours: ${combine.mix.miss?.toFixed(4)} (gap ${combine.mix.gap?.toFixed(4)} ± ${combine.mix.gapSe?.toFixed(4)}, ${combine.mix.verdict}) | tempering by ${combine.temper.by}: ${combine.temper.miss?.toFixed(4)} (gap ${combine.temper.gap?.toFixed(4)} ± ${combine.temper.gapSe?.toFixed(4)}, ${combine.temper.verdict})`);
console.log(`\nWrote ${target}`);
