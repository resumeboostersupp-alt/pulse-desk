// tabs20 item 3 (register 2026-12-21-tabs20-history-price-screen, descriptive): the report the entry names, before and
// after the price screen (src/lib/learn/price-screen.ts), on the catalysts5 export parts in a directory (fetched as
// scripts/learn-wl-challenger.mjs fetch does). Aggregates and the worst rows only; the raw parts stay outside the repo.
//   node --experimental-strip-types scripts/tabs20-screen.mjs <parts-dir> > out.json
import { readFileSync, readdirSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { screenSeries, SCREEN, SCREEN_VERSION } from "../src/lib/learn/price-screen.ts";

const dir = process.argv[2];
if (!dir) throw new Error("usage: tabs20-screen.mjs <parts-dir>");
const day = (n) => new Date(n * 86_400_000).toISOString().slice(0, 10);
const all = [];
const versions = new Set();
for (const f of readdirSync(dir).sort()) if (/^c5-\d+\.json\.gz$/.test(f)) { const b = JSON.parse(gunzipSync(readFileSync(`${dir}/${f}`)).toString("utf8")); versions.add(b.v); all.push(...b.symbols); }
const spy = all.find((x) => x.s === "SPY");
const M = spy.d;
const lo = Date.parse("2025-07-25") / 864e5, hi = Date.parse("2026-11-02") / 864e5, H = 20;
const st = () => ({ rows: 0, above100: 0, below90: 0, max: -Infinity, min: Infinity });
const add = (S, e) => { S.rows++; if (e > 1) S.above100++; if (e < -0.9) S.below90++; S.max = Math.max(S.max, e); S.min = Math.min(S.min, e); };
const before = st(), after = st(), beforeLiquid = st(), afterLiquid = st();
const kinds = {}, worst = [];
let series = 0, screened = 0, left = 0;
for (const x of all) {
  if (x.foreign || x.src !== "ms" || !x.d?.length) continue;
  series++;
  const d = x.d.map(day);
  const sc = screenSeries(d, x.c, x.v ?? null, x.sf ?? null);
  if (sc.hits.length) screened++;
  for (const h of sc.hits) kinds[h.kind] = (kinds[h.kind] ?? 0) + 1;
  left += sc.keep.filter((k) => !k).length;
  const at = new Map(x.d.map((n, i) => [n, i]));
  for (let m = 0; m + H < M.length; m++) {
    if (M[m] < lo || M[m] > hi) continue;
    const i = at.get(M[m]), j = at.get(M[m + H]);
    if (i == null || j == null) continue;
    const dvs = [];
    for (let k = Math.max(0, i - 19); k <= i; k++) if (x.v?.[k] > 0) dvs.push(x.v[k] * x.c[k]);
    dvs.sort((a, b) => a - b);
    const liquid = dvs.length >= 10 && dvs[dvs.length >> 1] >= 1e6;
    const spyR = spy.c[m + H] / spy.c[m];
    const e0 = x.c[j] / x.c[i] - spyR;
    add(before, e0); if (liquid) add(beforeLiquid, e0);
    let ok = true;
    for (let k = i; k <= j; k++) if (!sc.keep[k]) { ok = false; break; }
    if (!ok) continue;
    const e1 = sc.c[j] / sc.c[i] - spyR;
    add(after, e1); if (liquid) add(afterLiquid, e1);
    if (e1 > 3) worst.push({ s: x.s, from: day(M[m]), excess: Math.round(e1 * 1e4) / 1e4, liquid });
  }
}
worst.sort((a, b) => b.excess - a.excess);
const firstOf = (xs) => { const m = new Map(); for (const w of xs) if (!m.has(w.s)) m.set(w.s, w); return [...m.values()]; };
const firstPer = firstOf(worst);
console.log(JSON.stringify({ registerId: "2026-12-21-tabs20-history-price-screen", screenVersion: SCREEN_VERSION, constants: SCREEN, exportVersions: [...versions], window: { from: "2025-07-25", to: "2026-11-02", h: H }, series, seriesScreened: screened, hits: kinds, sessionsLeftOut: left, before, after, beforeLiquid, afterLiquid, worstAfter: firstPer.slice(0, 15), worstAfterLiquid: firstOf(worst.filter((w) => w.liquid)).slice(0, 15) }, null, 1));
