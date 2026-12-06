// The stocks of the after-hours history test (2026-12-07-after-hours-to-open-history), fixed by its register entry:
// the 500 largest companies in src/lib/universe-data.ts, the board's single stocks that are in that file, and the
// symbols in public/snapshots/under-10.json. Read from the repository only.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { universe } from "../src/lib/universe-data.ts";

const at = (p) => fileURLToPath(new URL(p, import.meta.url));

function universeMarkets() {
  return universe.markets;
}

function boardEquity() {
  const src = readFileSync(at("../src/lib/live-monitor.functions.ts"), "utf8");
  const start = src.indexOf("const BOARD_EQUITY");
  const body = src.slice(start, src.indexOf("];", start));
  return [...body.matchAll(/\["([A-Z.\-]+)",/g)].map((m) => m[1]);
}

function under10() {
  const raw = readFileSync(at("../public/snapshots/under-10.json"), "utf8");
  return [...new Set([...raw.matchAll(/"symbol":\s*"([A-Z.]{1,6})"/g)].map((m) => m[1]))];
}

export function historyStocks() {
  const markets = [...universeMarkets()].sort((a, b) => b.cap - a.cap);
  const inUniverse = new Set(markets.map((m) => m.s));
  const out = new Set(markets.slice(0, 500).map((m) => m.s));
  for (const s of boardEquity()) if (inUniverse.has(s)) out.add(s);
  for (const s of under10()) out.add(s);
  return [...out].sort();
}
