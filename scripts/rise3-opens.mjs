// rise3 item b: the opens beside the kept board of today's companies, from the checked reader's pages
// (scripts/rise1-fetch.mjs bars). An open is put on the board's own share basis by that day's close: it is kept only
// where both hold the day. Stored doubts go beside it. No request is made; both files stay outside the repository.
//   node --max-old-space-size=2500 --experimental-strip-types scripts/rise3-opens.mjs <bars dir> <list dir>
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { readBoard } from "./rise2-list.mjs";

const [bars, dir] = process.argv.slice(2), b = readBoard(dir), T = b.days.length, no0 = new Map(b.days.map((d, t) => [Date.parse(`${d}T00:00:00Z`) / 86_400_000, t])), row = new Map(b.syms.map((s, i) => [s, i]));
const O = b.syms.map(() => null), doubts = {}, spyO = new Float64Array(T).fill(Number.NaN), n = { stocks: 0, days: 0, opens: 0, noOpen: 0, closeMoved: 0, notInStore: 0 };
for (const f of readdirSync(bars).filter((x) => /^bars-\d+\.json\.gz$/.test(x)).sort()) for (const x of JSON.parse(gunzipSync(readFileSync(`${bars}/${f}`)).toString("utf8")).symbols) {
  const i = row.get(x.s);
  if (i === undefined && x.s !== "SPY") continue;
  const o = x.s === "SPY" ? spyO : new Float64Array(T).fill(Number.NaN), c = x.s === "SPY" ? b.spy : b.C[i];
  // One ratio of the two bases for the whole listing would do if no split came between; day by day needs no such guess.
  x.d.forEach((d, k) => { const t = no0.get(d); if (t === undefined || !(c[t] > 0)) return; if (x.s !== "SPY") n.days++; if (x.o[k] > 0 && x.c[k] > 0) { o[t] = (x.o[k] / x.c[k]) * c[t]; if (x.s !== "SPY") n.opens++; } else n.noOpen++; });
  if (x.s === "SPY") continue;
  // Has the store's close moved since the board was made (a repair)? Compared as day-to-day growth, free of the basis.
  for (let k = 1; k < x.d.length; k++) { const t = no0.get(x.d[k]), p = no0.get(x.d[k - 1]); if (t !== undefined && p !== undefined && c[t] > 0 && c[p] > 0 && Math.abs(x.c[k] / x.c[k - 1] / (c[t] / c[p]) - 1) > 0.005) n.closeMoved++; }
  O[i] = o; doubts[x.s] = x.doubts; n.stocks++;
}
n.notInStore = O.filter((x) => !x).length;
const out = Buffer.alloc(b.syms.length * T * 8);
O.forEach((o, i) => Buffer.from((o ?? new Float64Array(T).fill(Number.NaN)).buffer).copy(out, i * T * 8));
writeFileSync(`${dir}/opens.bin`, out);
writeFileSync(`${dir}/opens.json`, JSON.stringify({ spy: Array.from(spyO, (x) => (x > 0 ? x : null)), doubts, counts: n }));
console.log(JSON.stringify(n), "SPY opens", spyO.filter((x) => x > 0).length, "of", T);
