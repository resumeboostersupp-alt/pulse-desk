// sent4: the one count of how much of a market's fear or positions is only the price move before
// (register 2026-12-31-sent4-fear-and-positions-by-market). Reads files other rounds saved; asks no host. Everything
// after 2022-12-31 is dropped as a file is opened, before a figure is worked out.
//   node --experimental-strip-types scripts/sent4-count.mjs <folder of saved files> [--write]
import { readFileSync, writeFileSync } from "node:fs";
import { COUNT, countMarket, weeksOf, yearsNeeded } from "../src/lib/sent4/count.ts";
import { placeOf, RULE, SENT4_ID, weekMeans } from "../src/lib/sent4/rule.ts";

const dir = process.argv[2];
if (!dir) throw new Error("name the folder of saved files");
const open = (f) => JSON.parse(readFileSync(`${dir}/${f}`, "utf8"));
const inFrame = (xs) => [...new Map(xs.filter((x) => x[0] <= COUNT.last && Number.isFinite(x[1])))].sort((a, b) => (a[0] < b[0] ? -1 : 1));
const yahoo = (f) => {
  const r = open(f).chart.result[0], off = r.meta?.gmtoffset ?? 0, c = r.indicators.adjclose?.[0]?.adjclose ?? r.indicators.quote[0].close;
  return inFrame(r.timestamp.flatMap((t, i) => (typeof c[i] === "number" && c[i] > 0 ? [[new Date((t + off) * 1000).toISOString().slice(0, 10), c[i]]] : [])));
};
const coinbase = (c) => inFrame(open(`models4/coinbase-${c}.json`).candles.map((r) => [new Date(r[0] * 1000).toISOString().slice(0, 10), r[4]]));
const positions = (rows, long, short) => {
  const by = {};
  for (const r of rows) {
    const day = r.report_date_as_yyyy_mm_dd.slice(0, 10), net = Number(r[long]) - Number(r[short]);
    if (r[long] != null && r[short] != null && day <= COUNT.last) (by[r.cftc_contract_market_code.trim()] ??= []).push([day, net]);
  }
  for (const k of Object.keys(by)) by[k] = inFrame(by[k]);
  return by;
};
/** The place of each reading among the ones before it. */
const places = (xs, { window, min }) => xs.flatMap(([d, v], i) => { const p = placeOf(xs.slice(Math.max(0, i - window), i).map((x) => x[1]), v, min); return p == null ? [] : [[d, p]]; });
const tuesdays = (xs) => xs.filter(([d]) => new Date(`${d}T00:00:00Z`).getUTCDay() === 2);
const funding = (c) => {
  const day = new Map();
  for (const w of Object.values(open(`models4/deribit-funding-${c}.json`).windows)) for (const [t, v] of w) {
    const d = new Date(t).toISOString().slice(0, 10);
    if (d <= COUNT.last && Number.isFinite(v)) (day.get(d) ?? day.set(d, new Map()).get(d)).set(t, v);
  }
  return weekMeans(inFrame([...day].map(([d, m]) => [d, [...m.values()].reduce((a, x) => a + x, 0) / m.size])));
};

const goods = positions(open("models4/cftc-disagg.json"), "m_money_positions_long_all", "m_money_positions_short_all");
const money = positions(open("strat3/cftc-tff-currencies-2026-12-30.json"), "lev_money_positions_long", "lev_money_positions_short");
const yen = yahoo("history-world-yahoo-JPY_X.json").map(([d, c]) => [d, 1 / c]);
const rows = [
  countMarket("stocks", "fear", weeksOf(tuesdays(places(yahoo("history-us-yahoo-VIX.json"), RULE.fear)), yahoo("entry-oc-yahoo-SPY.json"))),
  ...[["gold", "088691", "entry-oc-yahoo-GLD.json"], ["silver", "084691", "entry-oc-yahoo-SLV.json"], ["copper", "085692", "entry-oc-yahoo-CPER.json"], ["oil", "067651", "entry-oc-yahoo-USO.json"], ["gas", "023651", "entry-oc-yahoo-UNG.json"], ["corn", "002602", "entry-oc-yahoo-CORN.json"], ["wheat", "001602", "entry-oc-yahoo-WEAT.json"], ["soybeans", "005602", "models4/yahoo-1d-ZS_F.json"]]
    .map(([m, code, f]) => countMarket(m, "positions", weeksOf(places(goods[code], RULE.positions), yahoo(f)))),
  countMarket("euro", "positions", weeksOf(places(money["099741"], RULE.positions), yahoo("history-world-yahoo-EURUSD_X.json"))),
  countMarket("yen", "positions", weeksOf(places(money["097741"], RULE.positions), yen)),
  countMarket("pound", "positions", weeksOf(places(money["096742"], RULE.positions), yahoo("history-world-yahoo-GBPUSD_X.json"))),
  ...["BTC", "ETH"].map((c) => countMarket(c === "BTC" ? "bitcoin" : "ether", "funding", weeksOf(tuesdays(places(funding(c), RULE.funding)), coinbase(c)))),
];
const forward = Object.fromEntries(["fear", "positions", "funding"].map((k) => [k, yearsNeeded(rows.filter((r) => r.kind === k))]));
console.table(rows); console.table(forward);
if (process.argv.includes("--write")) {
  writeFileSync(new URL("../src/lib/sent4/count-results.ts", import.meta.url), `// Written by scripts/sent4-count.mjs. Register: ${SENT4_ID}. Weeks to ${COUNT.last}; no price after a reading.
import type { Counted } from "./count.ts";
export const sent4Count: { registerId: string; countedOn: string; rows: Counted[]; forward: Record<"fear" | "positions" | "funding", { needed: number; aYear: number; years: number; open: boolean }> } = ${JSON.stringify({ registerId: SENT4_ID, countedOn: new Date().toISOString().slice(0, 10), rows, forward }, null, 1)};
`);
}
