// tests3-f, registers 2026-12-31-tests3f-*: the catalyst, drivers and models5-b studies run again as published (plain) and with every
// price level read on prices as they traded (traded). The site's own scripts in a scratch copy; the changed lines are below.
//   node research/tests/round3f-studies.mjs <plain|traded> copy | catalyst | readings | drivers | vol | regime | ranker   with
//   TESTS3_PARTS (price store files), TESTS3C_KEPT (the kept cache; only linked, never written), TESTS3F_WORK (scratch)
import { execFileSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { codeCopy } from "./round3c-copy.mjs";
import { patched } from "./round2-traded-band.mjs";

const LAST = "2026-12-01", norm = (s) => String(s).trim().toUpperCase().replace(/[./ ]/g, "-"), iso = (ms) => new Date(ms).toISOString().slice(0, 10);

/** Dated splits by stock: the price store's; before the store's first day of a stock, those its kept chart lists, and if it lists none, its kept split page's. */
export function splitFile(parts, kept, work) {
  const file = `${work}/splits.json`;
  if (existsSync(file)) return file;
  const store = new Map(), own = new Map();
  for (const f of readdirSync(parts).filter((x) => /^c5-\d+\.json\.gz$/.test(x)).sort()) for (const x of JSON.parse(gunzipSync(readFileSync(`${parts}/${f}`)).toString("utf8")).symbols) {
    if (x.foreign || !x.sf || !x.d?.length) continue;
    store.set(norm(x.s), { from: iso(x.d[0] * 86_400_000), list: x.d.map((n, i) => [iso(n * 86_400_000), Number(x.sf[i])]).filter(([, f]) => f > 0 && f !== 1) });
  }
  const pages = [...readdirSync(kept).filter((f) => /^(levels|entry-oc)-yahoo-.+\.json$/.test(f)), ...readdirSync(`${kept}/exploder-splits`).filter((f) => f.startsWith("yahoo-")).map((f) => `exploder-splits/${f}`)];
  for (const f of pages) {
    let r; try { r = JSON.parse(readFileSync(`${kept}/${f}`, "utf8")).chart.result[0]; } catch { continue; }
    const k = norm(f.replace(/^(exploder-splits\/yahoo|levels-yahoo|entry-oc-yahoo)-/, "").slice(0, -5)), a = Object.values(r?.events?.splits ?? {}).map((v) => [iso(v.date * 1000), v.numerator / v.denominator]);
    if (a.length && !own.has(k)) own.set(k, a);
  }
  const out = {};
  for (const k of new Set([...store.keys(), ...own.keys()])) { const s = store.get(k); out[k] = [...(own.get(k) ?? []).filter(([d]) => !s || d < s.from), ...(s?.list ?? [])].filter(([d]) => d <= LAST).sort((p, q) => (p[0] < q[0] ? -1 : 1)); }
  writeFileSync(file, JSON.stringify(out));
  return file;
}
const FACTOR = `import { readFileSync } from "node:fs";
const F = JSON.parse(readFileSync(process.env.TESTS3F_SPLITS, "utf8"));
/** Traded price over saved price on each day: every split dated after it. */
export function factorsOf(symbol, days) {
  const sp = F[String(symbol).trim().toUpperCase().replace(/[./ ]/g, "-")] ?? [], out = new Float64Array(days.length).fill(1);
  if (sp.length) for (let i = days.length - 1, k = sp.length - 1, f = 1; i >= 0; i--) { while (k >= 0 && sp[k][0] > days[i]) f *= sp[k--][1]; out[i] = f; }
  return out;
}
`;

const [CS, CL, DR, RE, M5] = ["catalyst-study", "catalyst-study-lib", "backtest-drivers", "backtest-drivers-readings", "backtest-models5-b"].map((x) => `scripts/${x}.mjs`);
const SAME = "const TEXT = new Map(), sameText = (d) => TEXT.get(d) ?? (TEXT.set(d, d), d);\n";
const IMPORT = `import { factorsOf } from "./tests3f-factor.mjs";\n`, OUT = "process.env.TESTS3F_OUT";
/** In both runs: the lists of names, and less memory. No figure may change by these: the plain run proves it. */
const BOTH = [
  [CS, "function loadPrices(", `${SAME}function loadPrices(`], [CS, "    dates.push(date);\n", "    dates.push(sameText(date));\n"],
  [CS, "// H1 cells.\n", `writeFileSync(${OUT} + "events.txt", events.any.map((e) => \`\${e.symbol}|\${e.d}|\${e.pb}\`).sort().join("\\n"));\n// H1 cells.\n`],
  [RE, "const files = readdirSync(CACHE)", `${SAME}const files = readdirSync(CACHE)`],
  [RE, "  const n = b.close.length;\n", "  const n = b.close.length; b.days = b.days.map(sameText); b.open = b.low = null;\n"],
  [RE, "  if (univ.length < 100) continue;\n", "  if (univ.length < 100) continue;\n  NAMES.push(...univ.map((u) => `${u.sym}|${t}`));\n"],
  [RE, "let datesUsed = 0;\n", "let datesUsed = 0; const NAMES = [];\n"],
  [RE, "log(`sample dates used ${datesUsed}`);\n", `log(\`sample dates used \${datesUsed}\`);\nwriteFileSync(${OUT} + "readings.txt", NAMES.sort().join("\\n"));\n`],
  [DR, "function loadStocks() {\n", `${SAME}const KEEP = new Set(readdirSync(CACHE).filter((f) => f.startsWith("cheap-stocks-yahoo-")).map((f) => norm(f.slice("cheap-stocks-yahoo-".length, -5))));
function loadStocks() {
  const WANT = new Set(spySeries(\`\${CACHE}below-line-swing-yahoo-SPY.json\`).b.days.filter((d) => d >= FIRST_SAMPLE && d <= CUTOFF).filter((_, i) => i % STEP === 0));\n`],
  [DR, "    out.push({ sym, b, dv20, idx: new Map(b.days.map((d, i) => [d, i])) });\n", "    b.days = b.days.map(sameText); b.open = b.low = null; for (const k of [\"close\", \"high\", \"volume\"]) b[k] = Float64Array.from(b[k]);\n    const idx = new Map(); b.days.forEach((d, i) => { if (WANT.has(d)) idx.set(d, i); });\n    out.push({ sym, b, dv20, idx });\n"],
  [DR, ".map((f) => JSON.parse(readFileSync(FINRA_DIR + f, \"utf8\")));", ".map((f) => { const r = JSON.parse(readFileSync(FINRA_DIR + f, \"utf8\")); return { date: r.date, rows: Object.fromEntries(Object.entries(r.rows).filter(([k]) => KEEP.has(norm(k)))) }; });"],
  [DR, "rows.set(norm(k), v);", "if (KEEP.has(norm(k))) rows.set(norm(k), [v[0], v[1]]);"],
  [DR, "  const X = [];\n", "  const X = { a: new Float64Array(740000 * W), n: 0, push(v) { this.a.set(v, W * this.n++); } };\n"],
  [DR, "  const flat = new Float64Array(rows.length * W);\n  X.forEach((v, r) => flat.set(v, r * W));\n", "  const flat = X.a.subarray(0, rows.length * W);\n"],
  [DR, "  const months = [...new Set(rows.map((o) => o.month))].sort();\n", `  stocks.length = 0; reports.length = 0; cal.clear(); for (const k of occ.keys()) occ.set(k, null);
  writeFileSync(${OUT} + "drivers.txt", rows.map((r) => \`\${r.sym}|\${r.day}\`).sort().join("\\n"));
  const months = [...new Set(rows.map((o) => o.month))].sort();\n`],
  [DR, "    const h = D.HORIZONS[k];\n    const model", `    const h = D.HORIZONS[k], kept = \`\${${OUT}}drivers-h\${h}.json\`;
    if (existsSync(kept)) { results.push(JSON.parse(readFileSync(kept, "utf8"))); continue; }
    fits.length = 0;
    const model`],
  [DR, "    log(`h=${h}: gain vs base", `    writeFileSync(\`\${${OUT}}fits-h\${h}.json\`, JSON.stringify(fits));\n    writeFileSync(kept, JSON.stringify(results[results.length - 1]));\n    log(\`h=\${h}: gain vs base`],
  // each fit is made twice where the published one is kept: as it was, and with a step that is halved while it makes the error worse
  [DR, "function fitNaN({ X, cols, y, mask, lambda = LAMBDA, start = null }) {\n", `const fits = []; let steadyStart = null;
function fitNaN(o) {
  if (!o.start) steadyStart = null;
  const s = fitOnce({ ...o, start: steadyStart, steady: true }); steadyStart = s.beta;
  if (process.env.TESTS3F_MODE === "traded") { fits.push([o.cols.length, s.halved]); return s; }
  const was = fitOnce(o); fits.push([o.cols.length, Math.max(...was.beta.map((b, j) => Math.abs(b - s.beta[j]))), s.halved]);
  return was;
}
function fitOnce({ X, cols, y, mask, lambda = LAMBDA, start = null, steady = false }) {\n`],
  [DR, "  for (let step = 0; step < 50; step++) {\n", `  let halved = 0, settled = false;
  const errorAt = (w) => { let e = 0; for (let a = 1; a < k; a++) e += (lambda * w[a] * w[a]) / 2; for (let i = 0; i < n0; i++) { if (!mask[i]) continue; let t = w[0]; for (let j = 0; j < d; j++) { const v = X[i * W + cols[j]]; if (Number.isFinite(v)) t += w[j + 1] * ((v - mean[j]) / sd[j]); } e += (t > 0 ? t + Math.log1p(Math.exp(-t)) : Math.log1p(Math.exp(t))) - y[i] * t; } return e; };
  for (let step = 0; step < 50; step++) {\n`],
  [DR, "    let big = 0;\n    for (let a = 0; a < k; a++) {\n      beta[a] -= delta[a];\n", `    let big = 0;
    if (steady) {
      const from = Float64Array.from(beta), now = errorAt(from); let t = 1, tries = 0, left = 0; for (let a = 0; a < k; a++) left += (g[a] * delta[a]) / 2;
      for (; ; t /= 2, tries++) { for (let a = 0; a < k; a++) beta[a] = from[a] - t * delta[a]; if (errorAt(beta) <= now * (1 + 1e-12)) break; if (tries > 40) throw new Error("no step made the error smaller"); }
      halved += tries; for (let a = 0; a < k; a++) big = Math.max(big, Math.abs(t * delta[a]));
      if (big < 1e-8 || left <= 1e-14 * now) { settled = true; break; }
      continue;
    }
    for (let a = 0; a < k; a++) {\n      beta[a] -= delta[a];\n`],
  [DR, "  return { beta, mean, sd, cols, n };\n", "  if (steady && !settled) throw new Error(\"a fit did not settle\");\n  return { beta, mean, sd, cols, n, halved };\n"],
  [M5, "function yahooBars(", `${SAME}function yahooBars(`], [M5, "    d.push(day); c.push(cc);\n", "    d.push(sameText(day)); c.push(cc);\n"],
  // short-sale shares kept as one row of figures a stock, for the kept charts only: a day is asked for as before
  [M5, "  const by = new Map(); // symbol -> Map(day -> share)\n", `  const files = readdirSync(dir).filter((f) => /^\\d{4}-\\d{2}-\\d{2}\\.json$/.test(f)), place = new Map(files.map((f, i) => [f.slice(0, 10), i])), wanted = new Set(panel().series.map((s) => s.id));
  const row = () => { const a = new Float64Array(files.length).fill(NaN); return { set: (d, x) => { a[place.get(d)] = x; }, get: (d) => { const x = a[place.get(d) ?? -1]; return Number.isNaN(x) ? undefined : x; } }; };
  const by = new Map(); // symbol -> day -> share\n`],
  [M5, "      if (!(v?.[1] > 0)) continue;\n      if (!by.has(s)) by.set(s, new Map());\n", "      if (!(v?.[1] > 0) || !wanted.has(s)) continue;\n      if (!by.has(s)) by.set(s, row());\n"],
  [M5, "  const dates = [...perDate.keys()].sort((a, b) => a - b);\n  const P = RK_COLS.length;\n", `  const dates = [...perDate.keys()].sort((a, b) => a - b);
  writeFileSync(\`\${${OUT}}ranker-\${h}.txt\`, dates.flatMap((D) => perDate.get(D).map((r) => \`\${series[r.sid].id}|\${master[D]}|\${r.cheap ? 1 : 0}\`)).sort().join("\\n"));
  const P = RK_COLS.length;\n`],
];
const on = (from) => [from, IMPORT + from];
export const TRADED = [
  [CS, ...on(`import { readFileSync, readdirSync, writeFileSync, existsSync } from "node:fs";`)],
  [CS, "  return { symbol: String(res.meta.symbol).toUpperCase(), dates, close, volume };\n", "  return { symbol: String(res.meta.symbol).toUpperCase(), dates, close, volume, f: factorsOf(res.meta.symbol, dates) };\n"],
  [CL, "!(p.close[k - 1] >= MIN_PRICE)", "!(p.close[k - 1] * (p.f?.[k - 1] ?? 1) >= MIN_PRICE)"],
  [CL, "before: p.close[k - 1] };", "before: p.close[k - 1] * (p.f?.[k - 1] ?? 1) };"],
  [CL, "const cost = a >= 10 ?", "const cost = a * (p.f?.[e] ?? 1) >= 10 ?"],
  [RE, ...on(`import { createHash } from "node:crypto";`)],
  [RE, "  stocks.push({ sym:", "  stocks.push({ f: factorsOf(f.slice(\"cheap-stocks-yahoo-\".length, -5), b.days), sym:"],
  [RE, "if (!(c[i] >= 1) ||", "if (!(c[i] * s.f[i] >= 1) ||"],
  [DR, ...on(`import { createHash } from "node:crypto";`)],
  [DR, "    out.push({ sym, b, dv20, idx });\n", "    out.push({ sym, b, dv20, idx, f: factorsOf(sym, b.days) });\n"],
  [DR, "s.b.close[i] >= 1 &&", "s.b.close[i] * s.f[i] >= 1 &&"],
  [M5, ...on(`import { createHash } from "node:crypto";`)],
  [M5, "      if (s) series.push({ id:", "      if (s) series.push({ f: factorsOf(f.slice(\"cheap-stocks-yahoo-\".length, -5), s.d), id:"],
  [M5, "if (s.c[t] < RULE.minPrice || t < 19)", "if (s.c[t] * s.f[t] < RULE.minPrice || t < 19)"],
  [M5, "cheap: c[t] < RULE.ranker.cheap,", "cheap: c[t] * s.f[t] < RULE.ranker.cheap,"],
];
const LINKS = /^(cheap-stocks-yahoo-.*|entry-oc-yahoo-.*|levels-yahoo-.*|explosive|drivers|occ-lean|exploder-splits|earnings-swing-nasdaq|earnings-surprise\.json|below-line-swing-yahoo-SPY\.json|squeeze-shortvol|xasset-yahoo-SPY\.json|xasset-cboe-VIX\.csv)$/;
const STEPS = { catalyst: [CS], readings: [RE], drivers: [DR], vol: [M5, "vol"], regime: [M5, "regime"], ranker: [M5, "ranker"] };

const [mode, step] = process.argv.slice(2), WORK = process.env.TESTS3F_WORK;
if (/^(plain|traded)$/.test(mode ?? "") && WORK) {
  mkdirSync(WORK, { recursive: true });
  const dir = `${WORK}/${mode}`, kept = process.env.TESTS3C_KEPT;
  if (step === "copy") {
    codeCopy(dir, [], kept, LINKS);
    // The studies' own list of stocks: twelve preferred shares and notes left it on 20 December, after they had run.
    writeFileSync(`${dir}/src/lib/cheap-universe-data.ts`, execFileSync("git", ["show", "9aa917d81:src/lib/cheap-universe-data.ts"], { maxBuffer: 1e8 }));
    patched(dir, [...BOTH, ...(mode === "traded" ? TRADED : [])]);
    writeFileSync(`${dir}/scripts/tests3f-factor.mjs`, FACTOR);
    mkdirSync(`${dir}/data/cache/models5`); cpSync(`${kept}/models5/b-commodity.json`, `${dir}/data/cache/models5/b-commodity.json`); // a copy: that script writes beside it
  } else if (STEPS[step]) {
    const env = { ...process.env, TESTS3F_SPLITS: splitFile(process.env.TESTS3_PARTS, kept, WORK), TESTS3F_OUT: `${WORK}/${mode}-`, TESTS3F_MODE: mode }; delete env.PULSE_CACHE; delete env.CATALYST_STUDY_CACHE;
    execFileSync(process.execPath, ["--max-old-space-size=1800", "--import", "./scripts/no-real-fetch.mjs", "--experimental-strip-types", `${dir}/${STEPS[step][0]}`, ...STEPS[step].slice(1)], { cwd: dir, env, stdio: "inherit" });
  }
}
