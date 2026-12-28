// src21-d (2026-12-28): the registered forward records whose entries name a Yahoo or Nasdaq store or address, as a table
// for research/src21/yahoo-nasdaq-plan.md. Reads research/register.json only; asks nothing and changes nothing.
//   node scripts/src21-price-records.mjs            prints the table
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const register = JSON.parse(readFileSync(new URL("../research/register.json", import.meta.url), "utf8"));
const entries = Object.values(register).find((v) => Array.isArray(v));
const NAMES = /yahoo|screen_days|closes_daily|universe_bars|day-quotes|nasdaq\.com|nasdaqtrader/gi;
const AS_OF = "2026-12-28";
/** What the record is priced in, by id: everything not named here is US stocks and funds. */
const KIND = [
  [/commodity-shock|shortage-tightness|gas-rbob/, "futures"],
  [/btc15|crypto-drivers/, "coins"],
  [/xasset|conformal-assets|breakout-rules|buying-windows|explosive4|shown-ranges/, "mixed"],
];
const MOVE = {
  futures: "no covered source",
  coins: "Coinbase, once its terms are read",
  mixed: "its US stocks only; the rest has no covered source",
  "US stocks": "Marketstack closes, after the overlap check",
};

export function priceRecords() {
  return entries
    .filter((e) => /forward|record/.test(e.id) && !e.amends && !e.id.includes("amendment"))
    .map((e) => {
      const text = JSON.stringify(e);
      const reads = [...new Set((text.match(NAMES) ?? []).map((x) => x.toLowerCase()))].sort();
      const later = [...new Set(text.match(/20(?:26|27|28|29|30)-\d\d-\d\d/g) ?? [])].filter((d) => d > AS_OF).sort();
      const kind = KIND.find(([re]) => re.test(e.id))?.[1] ?? "US stocks";
      return { id: e.id, kind, reads, last: later.at(-1) ?? null, move: MOVE[kind] };
    })
    .filter((r) => r.reads.length);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const rows = priceRecords();
  console.log("| Record | Priced in | Its entry names | Last date in its entry | Could move to |\n|---|---|---|---|---|");
  for (const r of rows) console.log(`| ${r.id} | ${r.kind} | ${r.reads.join(", ")} | ${r.last ?? "none named"} | ${r.move} |`);
  const by = (k) => rows.filter((r) => r.kind === k).length;
  console.log(`\n${rows.length} records: ${Object.keys(MOVE).map((k) => `${by(k)} ${k}`).join(", ")}.`);
}
