// strat3: the stored files behind the currency lines, read from the project's own cache outside the repository. No request is made.
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { cashOf } from "../src/lib/strat2/line.ts";
import { checkOf, parsePolicy, parseRates, SEVEN } from "../src/lib/strat3/line.ts";
import { cacheDir, chart } from "./strat2-lib.mjs";

const here = (p) => fileURLToPath(new URL(p, import.meta.url)), text = (p) => readFileSync(cacheDir() + p, "utf8");
export const FILE = { EUR: "EURUSD=X", GBP: "GBPUSD=X", AUD: "AUDUSD=X", NZD: "NZDUSD=X", JPY: "JPY=X", CAD: "USDCAD=X", CHF: "USDCHF=X" };
export const readPrices = () => parseRates(text("history-world-github-exchange-rates-daily.csv"));
export const readPolicy = () => parsePolicy(text("models4/bis-cbpol-M.csv"));
/** Yahoo's closes as dollars for one unit. */
export const yahooPairs = () => Object.fromEntries(SEVEN.map((c) => [c, chart(`entry-oc-yahoo-${FILE[c]}.json`, false).filter((x) => x[1] > 0).map(([d, v]) => [d, FILE[c].startsWith(c) && c !== "JPY" ? v : 1 / v])]));
/** Yearly market rates by country, from the kept workbook. */
export function market() {
  const r = spawnSync("python3", ["-c", "import json,openpyxl,sys\nw=openpyxl.load_workbook(sys.argv[1],read_only=True).worksheets[0].iter_rows(values_only=True)\nh=next(w);i,y,s=[h.index(k) for k in('iso','year','stir')]\nprint(json.dumps({f'{r[i]}{r[y]}':r[s] for r in w if r[y] and r[y]>1998}))", `${cacheDir()}history-world-jst-JSTdatasetR6.xlsx`], { encoding: "utf8" });
  if (r.status !== 0) throw new Error(r.stderr.slice(-1000));
  const at = JSON.parse(r.stdout), iso = { USD: "USA", EUR: "DEU", JPY: "JPN", GBP: "GBR", CHF: "CHE", CAD: "CAN", AUD: "AUS", SEK: "SWE" };
  return (c, y) => (iso[c] ? (at[`${iso[c]}${y}`] ?? null) : null);
}
export function runCheck() {
  const p = readPrices();
  return checkOf(p, readPolicy(), { fund: chart("xasset-yahoo-UUP.json"), index: chart("xasset-yahoo-DX-Y_NYB.json", false), yahoo: yahooPairs(), cash: cashOf(p.days, chart("history-us-yahoo-IRX-from1927.json", false)), market: market() });
}
export function second(file, mode) {
  const r = spawnSync("python3", ["-I", here(`../research/strat3/second/${file}.py`), mode, cacheDir()], { encoding: "utf8", maxBuffer: 1 << 28, timeout: 300_000 });
  if (r.status !== 0) throw new Error(`the second program stopped: ${r.error ?? r.stderr.slice(-2000)}`);
  return JSON.parse(r.stdout);
}
