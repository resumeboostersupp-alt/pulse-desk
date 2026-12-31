// sent5: how much of a survey, and of the positions sent4 could not count, is only the price move before
// (register 2026-12-31-sent5-surveys-flows-and-uncounted-lines). Reads files saved earlier; asks no host. Everything
// after 2022-12-31 is dropped as a file is opened.
//   node --experimental-strip-types scripts/sent5-count.mjs <folder of saved files> [positions.json] [--write]
// positions.json is the answer of /api/jobs?mode=mood-days-positions; without it only the survey is counted.
import { readFileSync, writeFileSync } from "node:fs";
import { COUNT, countMarket, weeksOf, yearsNeeded } from "../src/lib/sent4/count.ts";
import { monthEnd, placeOf, RULE } from "../src/lib/sent4/rule.ts";
import { SENT5_ID } from "../src/lib/sent5/keep.ts";
import { sentimentGaugesResults } from "../src/lib/sentiment-gauges-results.ts";

const [dir, second] = process.argv.slice(2).filter((a) => !a.startsWith("--"));
if (!dir) throw new Error("name the folder of saved files");
const open = (f) => JSON.parse(readFileSync(f, "utf8"));
const inFrame = (xs) => [...new Map(xs.filter((x) => x[0] <= COUNT.last && Number.isFinite(x[1])))].sort((a, b) => (a[0] < b[0] ? -1 : 1));
const yahoo = (f) => {
  const r = open(`${dir}/${f}`).chart.result[0], off = r.meta?.gmtoffset ?? 0, c = r.indicators.adjclose?.[0]?.adjclose ?? r.indicators.quote[0].close;
  return inFrame(r.timestamp.flatMap((t, i) => (typeof c[i] === "number" && c[i] > 0 ? [[new Date((t + off) * 1000).toISOString().slice(0, 10), c[i]]] : [])));
};
const coinbase = (c) => inFrame(open(`${dir}/models4/coinbase-${c}.json`).candles.map((r) => [new Date(r[0] * 1000).toISOString().slice(0, 10), r[4]]));
const places = (xs, { window, min }) => xs.flatMap(([d, v], i) => { const p = placeOf(xs.slice(Math.max(0, i - window), i).map((x) => x[1]), v, min); return p == null ? [] : [[d, p]]; });

const asked = inFrame(sentimentGaugesResults.sceHistory.map(([m, v]) => [monthEnd(m), v]));
const rows = [countMarket("survey-stocks", "survey", weeksOf(places(asked, RULE.survey), yahoo("entry-oc-yahoo-SPY.json")), { min: 60, block: 6 })];
if (second) {
  const held = open(second).weeks;
  const list = [["bonds", "043602", () => yahoo("xasset-yahoo-IEF.json")], ["dollar", "098662", () => yahoo("xasset-yahoo-UUP.json")], ["bitcoin-funds", "133741", () => coinbase("BTC")], ["ether-funds", "146021", () => coinbase("ETH")]];
  for (const [m, code, closes] of list) rows.push(countMarket(m, "positions", weeksOf(places(inFrame(held[code] ?? []), RULE.positions), closes())));
}
const forward = Object.fromEntries([...new Set(rows.map((r) => r.kind))].map((k) => [k, yearsNeeded(rows.filter((r) => r.kind === k))]));
console.table(rows); console.table(forward);
if (process.argv.includes("--write")) {
  writeFileSync(new URL("../src/lib/sent5/count-results.ts", import.meta.url), `// Written by scripts/sent5-count.mjs. Register: ${SENT5_ID}. To ${COUNT.last}; no price after a reading.
import type { Counted } from "../sent4/count.ts";
export const sent5Count: { registerId: string; countedOn: string; rows: Counted[]; forward: Partial<Record<"survey" | "positions", { needed: number; aYear: number; years: number; open: boolean }>> } = ${JSON.stringify({ registerId: SENT5_ID, countedOn: new Date().toISOString().slice(0, 10), rows, forward }, null, 1)};
`);
}
