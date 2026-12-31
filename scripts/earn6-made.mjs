// earn6: made-up companies with turns put in by hand, in the shape of the site's own exports (fh: filed figures, fl: measures
// by report, fx: the figures no store holds yet). Every truth here is written down before a program sees the figures.
//   node scripts/earn6-made.mjs <empty dir>      writes fh-0000, fl-0000, fx-0000.jsonl.gz and truth.json
import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";

const HISTORY = 13, NI = 9, TAG = "Revenues", OTHER = "RevenueFromContractWithCustomerExcludingAssessedTax";
export const END = (i) => new Date(Date.UTC(2010, 3 + 3 * i, 0)).toISOString().slice(0, 10);
const plus = (day, n) => new Date(Date.parse(day) + n * 86_400_000).toISOString().slice(0, 10);
const FILED = (i) => plus(END(i), 40);
/** A line that holds, falls to a low and rises again: the turn shows two quarters after the low. */
const dip = (n, low, { high = 0.3, bottom = 0.1, after = 0.05, back = null } = {}) => Array.from({ length: n }, (_, i) => (i <= low - 4 ? high : i <= low ? high - ((high - bottom) * (i - low + 4)) / 4 : back && i > low + 2 ? bottom + back * (i - low - 2) : bottom + after * (i - low)));

/** Sales (twelve months) that grow by g[i] on the year before. */
const salesOf = (g, start = 100e6) => { const s = []; for (let i = 0; i < g.length; i++) s.push(i < 4 ? start : s[i - 4] * (1 + g[i])); return s; };

export function madeCompanies() {
  const out = [], n = 40;
  const add = (cik, made, truth, note) => out.push({ cik: String(cik), symbol: `MADE${cik}`, note, truth, fh: made.fh ?? [], fl: made.fl ?? [], fx: made.fx ?? [] });
  const history = (sales, margin, o = {}) => sales.flatMap((s, i) => {
    if (o.gone?.includes(i)) return [];
    const vals = Array(HISTORY).fill(null); vals[NI] = margin[i] == null ? null : s * margin[i];
    const tag = o.newTag != null && i >= o.newTag ? OTHER : TAG, rows = [[o.filed?.[i] ?? FILED(i), END(i), null, vals, { [tag]: s }]];
    if (o.restate?.[i]) { const v = [...vals]; v[NI] *= o.restate[i]; rows.push([plus(FILED(i), 20), END(i), null, v, { [tag]: s * o.restate[i] }]); }
    return rows;
  });
  const flat = Array(n).fill(0.2), g = dip(n, 20);
  add(1, { fh: history(salesOf(g), flat) }, { sales: [["up", 22]] }, "sales growth falls and turns up");
  add(2, { fh: history(salesOf(g.map((x) => 0.4 - x)), flat) }, { sales: [["down", 22]] }, "sales growth rises and turns down");
  add(3, { fh: history(salesOf(flat), dip(n, 24, { high: 0.12, bottom: 0.06, after: 0.02 })) }, { margin: [["up", 26]] }, "margin turns up");
  add(4, { fh: history(salesOf(g), flat, { gone: [18] }) }, { sales: [] }, "the same turn with a quarter missing before the low: unknown, so no turn");
  add(5, { fh: history(salesOf(g), flat, { restate: { 19: 0.8, 20: 1.4, 21: 0.7 } }) }, { sales: [["up", 22]] }, "restated later: the first figure stands");
  add(6, { fh: history(salesOf(g), flat, { newTag: 17 }) }, { sales: [] }, "sales move to another heading: growth is unknown for a year, never 0");
  add(7, { fh: history(salesOf(dip(n, 20, { back: 0.01 })), flat) }, { sales: [["up", 22]] }, "a turn that loses most of its move at once");
  add(8, { fh: history(salesOf(g, 1e6), flat) }, { sales: [], margin: [] }, "too small to read");
  add(9, { fh: history(salesOf(dip(n, 20, { high: 0.14, bottom: 0.1, after: 0.05 })), flat) }, { sales: [] }, "the fall before was less than one move");
  add(10, { fh: history(salesOf(g), flat, { filed: { 20: plus(FILED(22), 3) } }) }, { sales: [["up", 22, plus(FILED(22), 3)]] }, "one report came very late: known only from that day");
  const report = (f, i) => ({ accession: `made-${i}`, form: i % 4 === 3 ? "10-K" : "10-Q", kind: "periodic", filed: FILED(i), f: { xbrl_end: END(i), ...f } });
  const lineOf = (key, xs) => xs.map((x, i) => report(x == null ? {} : { [key]: x }, i));
  add(11, { fl: lineOf("runway_months", dip(n, 30, { high: 24, bottom: 8, after: 3 })) }, { cash: [["up", 32]] }, "months of cash turn up");
  add(12, { fl: lineOf("runway_months", dip(n, 30, { high: 24, bottom: 8, after: 3 }).map((x, i) => (i === 27 ? null : x))) }, { cash: [] }, "a quarter without a burn is unknown, not zero");
  add(13, { fl: lineOf("share_chg_12m", dip(n, 30, { high: -0.3, bottom: -0.1, after: -0.03 }).map((x) => Math.log(1 + x + 0.12))) }, { shares: [["down", 32]] }, "share growth turns down");
  add(14, { fl: lineOf("share_chg_12m", flat.map((_, i) => (i >= 28 && i < 32 ? Math.log(2) : 0.01))) }, { shares: [] }, "a two-for-one split is no trend");
  add(15, { fl: lineOf("debt_assets", dip(n, 30, { high: 0.5, bottom: 0.3, after: 0.04 })) }, { debt: [["up", 32]] }, "debt turns up");
  const sales = salesOf(Array(n).fill(0.05)), x = dip(n, 20, { high: 0.2, bottom: -0.2, after: 0.1 }), inv = []; // inventories that grow by sales growth plus x
  for (let i = 0; i < n; i++) inv.push(i < 4 ? 20e6 : inv[i - 4] * (1.05 + x[i]));
  const extra = (name, xs) => xs.flatMap((v, i) => (v == null ? [] : [[FILED(i), END(i), name, v]]));
  add(16, { fh: history(sales, flat), fx: extra("inventory", inv) }, { stock: [["up", 22]], sales: [] }, "unsold goods grow faster than sales again");
  add(17, { fh: history(sales, flat), fx: extra("receivables", inv) }, { owed: [["up", 22]] }, "money owed by customers does");
  add(18, { fx: [...extra("dueSoon", dip(n, 25, { high: 90, bottom: 20, after: 15 })), ...extra("cashHeld", Array(n).fill(100))] }, { due: [["up", 27]] }, "debt due soon against cash turns up");
  const cap = []; for (let i = 0, c = dip(n, 20, { high: 0.5, bottom: -0.1, after: 0.12 }); i < n; i++) cap.push(i < 4 ? 8e6 : cap[i - 4] * (1 + c[i]));
  add(19, { fh: history(sales, flat), fx: extra("capex", cap) }, { capex: [["up", 22]] }, "spending on plant turns up");
  add(20, { fh: history(sales, flat), fx: extra("inventory", inv.map((v, i) => (i === 21 ? null : v))) }, { stock: [] }, "inventories missing in one quarter");
  return out;
}
export function writeMade(dir, cos = madeCompanies()) {
  const z = (name, rows) => writeFileSync(`${dir}/${name}-0000.jsonl.gz`, gzipSync(rows.map((r) => JSON.stringify(r)).join("\n") + "\n"));
  z("fh", cos.filter((c) => c.fh.length).map((c) => ({ cik: c.cik, symbol: c.symbol, rows: c.fh })));
  z("fl", cos.flatMap((c) => c.fl.map((r) => ({ cik: c.cik, symbol: c.symbol, ...r }))));
  z("fx", cos.filter((c) => c.fx.length).map((c) => ({ cik: c.cik, rows: c.fx })));
}
if (process.argv[1] === fileURLToPath(import.meta.url)) { writeMade(process.argv[2]); console.log(`${madeCompanies().length} made-up companies`); }
