// sig21: which of the study's funds the stores hold, from when to when, and how many closes. It reads no return and
// prints no price: only days are counted. Written and run before the batch was registered.
//   node --experimental-strip-types scripts/sig21-coverage.mjs <funds.json> <out.json>
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import * as F from "../src/lib/sig21/funds.ts";

const day = (n) => new Date(n * 86_400_000).toISOString().slice(0, 10);
const got = JSON.parse(readFileSync(process.argv[2], "utf8"));
const store = {};
for (const s of F.ALL_FUNDS) {
  const x = got.funds[s];
  if (!x) { store[s] = null; continue; }
  let gap = 0;
  for (let i = 1; i < x.d.length; i++) gap = Math.max(gap, x.d[i] - x.d[i - 1]);
  store[s] = { from: day(x.d[0]), to: day(x.d.at(-1)), closes: x.d.length, longestGapDays: gap, withVolume: (x.v ?? []).filter((v) => v > 0).length, splits: (x.sf ?? []).filter((v) => v > 0 && v !== 1).length };
}
const charts = {};
for (const s of ["BIL", "DBC", "DIA", "EEM", "EFA", "EWA", "EWC", "EWG", "EWJ", "EWU", "GLD", "HYG", "IEF", "IWM", "LQD", "MDY", "QQQ", "SLV", "SPY", "TLT", "USO", "VNQ"]) {
  const f = `data/cache/below-line-swing-yahoo-${s}.json`;
  if (!existsSync(f)) { charts[s] = null; continue; }
  const r = JSON.parse(readFileSync(f, "utf8"))?.chart?.result?.[0], a = r?.indicators?.adjclose?.[0]?.adjclose ?? [], ts = r?.timestamp ?? [];
  const ok = ts.filter((_, i) => a[i] > 0), q = r?.indicators?.quote?.[0]?.volume ?? [];
  charts[s] = { from: day(ok[0] / 86400), to: day(ok.at(-1) / 86400), closes: ok.length, withVolume: q.filter((v) => v > 0).length };
}
const out = { readAt: got.readAt, exportVersions: got.versions, store, charts };
writeFileSync(process.argv[3], JSON.stringify(out, null, 1) + "\n");
console.log(JSON.stringify(out, null, 1));
