// tests2, register 2026-12-29-tests2-under-ten-band-on-traded-prices: the two published Under $10 scripts, run as they
// were and then with the $1 / $10 lines and the cost table read on prices as they traded. The scripts themselves are not
// copied or edited in the repository: this file makes a scratch copy of the code, changes the lines named below, and
// refuses to run when a line is not found exactly once. Aggregates only are written.
//
//   node --max-old-space-size=6144 --experimental-strip-types research/tests/round2-traded-band.mjs <chart cache> <export parts> <scratch> <out.json>
import { cpSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { gunzipSync } from "node:zlib";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const CUT = "2026-12-01";
const norm = (s) => String(s).trim().toUpperCase().replace(/[./ ]/g, "-");
const day = (n) => new Date(n * 86_400_000).toISOString().slice(0, 10);

/** The lines that change, each found exactly once: [file, from, to]. */
export const EDITS = [
  ["src/lib/cheap-screen.ts", "inGroup: close >= CHEAP_RULE.minPrice && close < CHEAP_RULE.maxPrice &&", "inGroup: close * ((bars as { factor?: number[] }).factor?.[i] ?? 1) >= CHEAP_RULE.minPrice && close * ((bars as { factor?: number[] }).factor?.[i] ?? 1) < CHEAP_RULE.maxPrice &&"],
  ["scripts/backtest-m6-next-open.mjs", "ret: bars.closes[i + H] / entry - 1 - costMult * costAt(entry)", "ret: bars.closes[i + H] / entry - 1 - costMult * costAt(entry * (bars.factor?.[i + 1] ?? 1))"],
  ["scripts/backtest-m6-next-open.mjs", "      if (b.closes.length >= 63) series.set(", "      if (!addFactor(b, f)) continue;\n      if (b.closes.length >= 63) series.set("],
  ["scripts/backtest-m6-next-open.mjs", "export const costAt =", "import { addFactor } from \"./tests2-factor.mjs\";\nexport const costAt ="],
  ["scripts/backtest-m7-vol-matched.mjs", "      if (b.closes.length >= 63) series.set(", "      if (!addFactor(b, f)) continue;\n      if (b.closes.length >= 63) series.set("],
  ["scripts/backtest-m7-vol-matched.mjs", "r2: o.ret - costAt(entryPx)", "r2: o.ret - costAt(entryPx * (bars.factor?.[m.i + 1] ?? 1))"],
  ["scripts/backtest-m7-vol-matched.mjs", "import { m6NextOpenResults } from \"../src/lib/m6-next-open-results.ts\";", "import { readFileSync as readM6 } from \"node:fs\";\nimport { addFactor } from \"./tests2-factor.mjs\";\nconst m6NextOpenResults = JSON.parse(readM6(process.env.TESTS2_M6, \"utf8\"));"],
];

const FACTOR = `import { readFileSync } from "node:fs";
const F = JSON.parse(readFileSync(process.env.TESTS2_FACTORS, "utf8"));
const NORM = (s) => String(s).trim().toUpperCase().replace(/[./ ]/g, "-");
/** Puts the traded-over-saved factor on each bar; false when the stock is to be left out of this run. */
export function addFactor(b, file) {
  const sp = F[NORM(file.slice("cheap-stocks-yahoo-".length, -".json".length))];
  if (!sp) return process.env.TESTS2_MISSING !== "out";
  b.factor = new Array(b.days.length).fill(1);
  if (sp.length) for (let i = b.days.length - 1, k = sp.length - 1, f = 1; i >= 0; i--) {
    while (k >= 0 && sp[k][0] > b.days[i]) f *= sp[k--][1];
    b.factor[i] = f;
  }
  return true;
}
`;

export function patched(dir, edits = EDITS) {
  for (const [file, from, to] of edits) {
    const p = `${dir}/${file}`, t = readFileSync(p, "utf8");
    if (t.split(from).length !== 2) throw new Error(`${file}: the line to change is there ${t.split(from).length - 1} times: ${from.slice(0, 60)}`);
    writeFileSync(p, t.replace(from, () => to));
  }
  writeFileSync(`${dir}/scripts/tests2-factor.mjs`, FACTOR);
}

/** Dated splits per symbol, oldest first, none after the day the charts end. */
export function splitsOf(symbols, cut = CUT) {
  const out = {};
  for (const x of symbols) {
    if (x.foreign || !x.sf || !x.d?.length) continue;
    const a = [];
    x.d.forEach((n, i) => { const f = Number(x.sf[i]), d = day(n); if (f > 0 && f !== 1 && d <= cut) a.push([d, f]); });
    out[norm(x.s)] = a.sort((p, q) => (p[0] < q[0] ? -1 : 1));
  }
  return out;
}

const pct = (a, b) => (b ? Math.round((a / b) * 1e4) / 1e4 : null);

async function main([cache, parts, scratch, outFile]) {
  mkdirSync(scratch, { recursive: true });
  const symbols = [];
  for (const f of readdirSync(parts).filter((x) => /^c5-\d+\.json\.gz$/.test(x)).sort()) symbols.push(...JSON.parse(gunzipSync(readFileSync(`${parts}/${f}`)).toString("utf8")).symbols);
  const factors = splitsOf(symbols);
  if (Object.keys(factors).length < Number(process.env.TESTS2_MIN ?? 2000)) throw new Error(`only ${Object.keys(factors).length} stocks have dated splits: the run stops with no result`);
  writeFileSync(`${scratch}/factors.json`, JSON.stringify(factors));

  const copy = (name) => {
    const dir = `${scratch}/${name}`;
    rmSync(dir, { recursive: true, force: true });
    for (const d of ["src/lib", "scripts"]) cpSync(`${REPO}/${d}`, `${dir}/${d}`, { recursive: true });
    mkdirSync(`${dir}/research`, { recursive: true });
    cpSync(`${REPO}/research/register.json`, `${dir}/research/register.json`);
    return dir;
  };
  const run = (dir, script, out, env = {}) => {
    execFileSync(process.execPath, ["--max-old-space-size=6144", "--experimental-strip-types", `${dir}/scripts/${script}`, out], { env: { ...process.env, M6_CACHE: cache, ...env }, stdio: "inherit" });
    return JSON.parse(readFileSync(out, "utf8"));
  };
  const plain = copy("plain"), band = copy("band");
  patched(band);
  const env = { TESTS2_FACTORS: `${scratch}/factors.json`, TESTS2_M6: `${scratch}/m6-2.json` };
  const res = {};
  res.asPublished = { m6: run(plain, "backtest-m6-next-open.mjs", `${scratch}/m6-1.json`), m7: run(plain, "backtest-m7-vol-matched.mjs", `${scratch}/m7-1.json`) };
  res.traded = { m6: run(band, "backtest-m6-next-open.mjs", env.TESTS2_M6, env), m7: run(band, "backtest-m7-vol-matched.mjs", `${scratch}/m7-2.json`, env) };
  const out3 = { ...env, TESTS2_M6: `${scratch}/m6-3.json`, TESTS2_MISSING: "out" };
  res.tradedHeldOnly = { m6: run(band, "backtest-m6-next-open.mjs", out3.TESTS2_M6, out3), m7: run(band, "backtest-m7-vol-matched.mjs", `${scratch}/m7-3.json`, out3) };

  // Who leaves and who joins, and whether the rebuilt price is the one that traded.
  const { parseWithOpens } = await import(`${plain}/scripts/backtest-m6-next-open.mjs`);
  const { flagHistory } = await import(`${plain}/src/lib/cheap-screen.ts`);
  const B = await import(`${band}/src/lib/cheap-screen.ts`);
  process.env.TESTS2_FACTORS = env.TESTS2_FACTORS;
  const { addFactor } = await import(`${band}/scripts/tests2-factor.mjs`);
  const series = new Map();
  let notHeld = 0, withSplit = 0;
  for (const f of readdirSync(cache).filter((x) => /^cheap-stocks-yahoo-.+\.json$/.test(x)).sort()) {
    let b;
    try { b = parseWithOpens(JSON.parse(readFileSync(`${cache}/${f}`, "utf8"))); } catch { continue; }
    if (b.closes.length < 63) continue;
    const s = f.slice("cheap-stocks-yahoo-".length, -5);
    addFactor(b, f);
    if (!b.factor) notHeld++;
    else if (factors[norm(s)].length) withSplit++;
    series.set(s, b);
  }
  const a = flagHistory(series), t = B.flagHistory(series);
  const c = { was: 0, now: 0, leftUnder1: 0, leftOver10: 0, joinedFromOver10: 0, joinedFromUnder1: 0 };
  const px = (s, i) => { const b = series.get(s); return [b.closes[i], b.closes[i] * (b.factor?.[i] ?? 1)]; };
  const sets = (g) => new Map([...g].map(([d, m]) => [d, new Map(m.map((x) => [x.symbol, x.i]))]));
  const ga = sets(a.groupByDay), gt = sets(t.groupByDay);
  for (const [d, m] of ga) for (const [s, i] of m) { c.was++; if (!gt.get(d)?.has(s)) { if (px(s, i)[1] < 1) c.leftUnder1++; else c.leftOver10++; } }
  for (const [d, m] of gt) for (const [s, i] of m) { c.now++; if (!ga.get(d)?.has(s)) { if (px(s, i)[0] >= 10) c.joinedFromOver10++; else c.joinedFromUnder1++; } }
  const flags = Object.fromEntries(["A", "B"].map((k) => {
    const x = new Set(a.flags[k].map((f) => `${f.symbol}|${f.day}`)), y = new Set(t.flags[k].map((f) => `${f.symbol}|${f.day}`));
    return [k, { was: x.size, now: y.size, left: [...x].filter((q) => !y.has(q)).length, joined: [...y].filter((q) => !x.has(q)).length }];
  }));
  const near = { days: 0, onSplitStocks: 0, savedWithin2: 0, tradedWithin2: 0, savedWithin2Split: 0, tradedWithin2Split: 0, exportFrom: null };
  const byNorm = new Map([...series].map(([s, b]) => [norm(s), b]));
  for (const x of symbols) {
    if (x.foreign || !x.d?.length || !x.c?.length) continue;
    const b = byNorm.get(norm(x.s));
    if (!b?.factor) continue;
    const at = new Map(b.days.map((d, i) => [d, i])), split = factors[norm(x.s)].length > 0;
    x.d.forEach((n, k) => {
      const d = day(n), i = at.get(d), v = Number(x.c[k]);
      if (i == null || !(v > 0)) return;
      if (!near.exportFrom || d < near.exportFrom) near.exportFrom = d;
      const sv = Math.abs(b.closes[i] / v - 1) <= 0.02, tr = Math.abs((b.closes[i] * b.factor[i]) / v - 1) <= 0.02;
      near.days++; if (sv) near.savedWithin2++; if (tr) near.tradedWithin2++;
      if (split) { near.onSplitStocks++; if (sv) near.savedWithin2Split++; if (tr) near.tradedWithin2Split++; }
    });
  }
  const out = { registerId: "2026-12-29-tests2-under-ten-band-on-traded-prices", ranAt: new Date().toISOString(), stocks: series.size, notInExport: notHeld, withASplit: withSplit, group: { ...c, leftShare: pct(c.leftUnder1 + c.leftOver10, c.was), joinedShare: pct(c.joinedFromOver10 + c.joinedFromUnder1, c.was) }, flags, priceCheck: near, ...res };
  writeFileSync(outFile, JSON.stringify(out, null, 1));
  console.log(JSON.stringify({ ...out, asPublished: undefined, traded: undefined, tradedHeldOnly: undefined }, null, 1));
  for (const k of ["asPublished", "traded", "tradedHeldOnly"]) {
    for (const q of out[k].m6.oneX.arms) console.log(k, "next open", q.id, q.verdict, "excess", q.first.excess, q.second.excess, q.whole.excess, "z", q.first.z, q.second.z, "avg", q.whole.avg, "base", q.whole.baseAvg);
    for (const q of out[k].m7.arms) console.log(k, "matched", q.id, "jump", q.jumpVerdict, q.whole.mean.jump, q.first.z.jump, q.second.z.jump, "return", q.returnVerdict, q.whole.mean.r1, q.first.z.r1, q.second.z.r1, "harness", q.unmatched.harnessOk);
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) await main(process.argv.slice(2));
