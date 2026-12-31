// tests3-e, register 2026-12-31-tests3e-sharp-rise-tests-on-traded-prices: the sharp-rise studies run again as published
// (plain) and with every price level read on prices as they traded (traded): the $1 lines, the older score's price
// condition, one cost table. The site's own scripts in a scratch copy; the changed lines are below. Asks nobody.
//   node research/tests/round3e-rise.mjs <plain|traded> copy | v1 | v2 | life | v3 | exits | header | m8   with
//   TESTS3_PARTS (price store files), TESTS3C_KEPT (the kept cache; only linked, never written), TESTS3C_WORK (scratch)
import { execFileSync } from "node:child_process";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { codeCopy, factorFile } from "./round3c-copy.mjs";
import { patched } from "./round2-traded-band.mjs";

const [V1, V2, V3, EX, TH, M8, SQ] = ["explosive", "explosive-v2", "explosive-v3", "exploder-exits", "ticker-header", "m8-squeeze-vol-matched", "squeeze"].map((x) => `scripts/backtest-${x}.mjs`);
const SAME = "const TEXT = new Map(), sameText = (d) => TEXT.get(d) ?? (TEXT.set(d, d), d);\n";
const CUT = "    if (b.closes.length < L.minBars) continue;\n", ROWS = "  log(`rows ${rows.length} on ${dates} dates`);\n", LIST = (v) => `  writeFileSync(process.env.TESTS3E_ROWS + "${v}.txt", rows.map((r) => \`\${r.sym}|\${r.day}\`).sort().join("\\n"));\n`;
const VALS = (c, v) => `companyValues(${c}, ${v}, i, s.spy, s.fund);\n`;
/** The published fit (traded = false): each fit is made again by the steady one and the widest gap between two weights is kept. */
const FIT = (traded) => ["src/lib/explosive-v2.ts", "export function fitLogit(X: ReadonlyArray<ArrayLike<number>>, y: ArrayLike<number>, opts: { l2?: number; iters?: number; keep?: (i: number) => boolean } = {}): number[] {", `import { steadyFit } from "./tests3/steady-fit.ts";
import { appendFileSync } from "node:fs";
export function fitLogit(X: any, y: any, opts: any = {}): number[] {
  const g = new Map<string, { x: number[]; n: number; y: number }>();
  for (let i = 0; i < X.length; i++) { const x = Array.from(X[i] as number[], (v) => Math.round(v * 1e6) / 1e6), k = x.join(","), a = g.get(k) ?? { x, n: 0, y: 0 }; a.n++; a.y += y[i]; g.set(k, a); }
  const f = steadyFit([...g.values()], { l2: opts.l2 ?? LINES.l2 });
  if (!f.settled) throw new Error("a fit did not settle: " + f.why);
  const now = [f.a, ...f.w]${traded ? "" : ", was = fitFullSteps(X, y, opts)"};
  appendFileSync(process.env.TESTS3E_FITS!, ${traded ? "f.halvings" : "Math.max(...now.map((b, j) => Math.abs(b - was[j])))"} + "\\n");
  return ${traded ? "now" : "was"};
}
export function fitFullSteps(X: ReadonlyArray<ArrayLike<number>>, y: ArrayLike<number>, opts: { l2?: number; iters?: number; keep?: (i: number) => boolean } = {}): number[] {`];
/** In both runs: the lists of rows and picks, one copy of each date's text and readings worked out stock by stock (memory). */
const BOTH = [
  [V1, "    const idx = new Map(b.days.map((d, i) => [d, i]));\n", "    b.days = b.days.map(sameText);\n    const idx = new Map(b.days.map((d, i) => [d, i]));\n"],
  [V1, "function loadStocks() {", `${SAME}function loadStocks() {`],
  ...[V2, V3].flatMap((f) => [[f, CUT, `${CUT}    b.days = b.days.map(sameText);\n`], [f, "function loadStocks(market) {", `${SAME}function loadStocks(market) {`]]),
  [V2, ROWS, ROWS + LIST("v2")], [V3, ROWS, ROWS + LIST("v3")],
  [V3, "  const out = [];\n  for (const f of files) {", "  const out = [], WANT = finraReports().map((r) => addSessions(r.date, PUBLISH_LAG));\n  for (const f of files) {"],
  [V3, "      idx: new Map(b.days.map((d, i) => [d, i])),\n    });\n", "      idx: new Map(b.days.map((d, i) => [d, i])),\n    });\n    const own = out[out.length - 1]; own.rd = new Map();\n    for (const t of WANT) { const i = own.idx.get(t); if (i != null && i >= L.minBars - 1 && t >= L.search[0]) own.rd.set(i, stockReadings(own, i)); }\n    own.prep = own.h = own.l = own.o = null;\n"],
  [V3, "live.map(({ s, i }) => stockReadings(s, i))", "live.map(({ s, i }) => { const r = s.rd.get(i); s.rd.delete(i); return r; })"],
  [EX, "  // ---- the match against the study\n", `  const nameOf = (r) => \`\${panel.symbols[P.sym[r]].s}|\${gridDates[P.grid[r]]}\`, part = (f) => { let n = 0, e = 0, c = 0; for (let r = 0; r < R; r++) if (checkMask[r] && f(r)) { n++; e += P.explode[r]; c += P.collapse[r]; } return { n, up: e / n, down: c / n }; };
  writeFileSync(process.env.TESTS3E_ROWS + "picks.txt", Array.from({ length: R }, (_, r) => r).filter((r) => top[r]).map(nameOf).sort().join("\\n"));
  writeFileSync(process.env.TESTS3E_ROWS + "price.json", JSON.stringify({ all: part(() => true), picks: part((r) => top[r]), fifths: [0, 1, 2, 3, 4].map((g) => part((r) => groupsById.get(12)[r] === g)) }));
  // ---- the match against the study\n`],
  [EX, "    const days = raw.days.slice(0, n);\n", "    const days = raw.days.slice(0, n).map(sameText);\n"],
  [EX, "async function loadPanel(market) {", `${SAME}async function loadPanel(market) {`],
  [SQ, "idx: new Map(b.days.map((d, i) => [d, i]))", "idx: new Map(b.days.map((d, i) => [(b.days[i] = sameText(d)), i]))"],
  [SQ, "export function loadStocks() {", `export ${SAME}export function loadStocks() {`],
  [M8, `import { CUTOFF, loadStocks, norm } from`, `import { sameText, CUTOFF, loadStocks, norm } from`],
  [M8, "b.days.forEach((d, k) => m.set(d, b.opens[k]));", "b.days.forEach((d, k) => m.set(sameText(d), b.opens[k]));"],
];
const FACTOR = `import { addFactor } from "./tests2-factor.mjs";`;
export const TRADED = [
  ...[V1, V2, V3, EX, TH, SQ].map((f) => [f, `import { createHash } from "node:crypto";`, `import { createHash } from "node:crypto";\n${FACTOR}`]).filter(([f]) => f !== EX),
  [EX, `import { parseChart } from`, `${FACTOR}\nimport { exploderScore, EXPLODER_SCORE_IDS } from "../src/lib/exploder-score.ts";\nimport { parseChart } from`],
  [V1, "    if (!b || b.close.length < 80) continue;\n", "    if (!b || b.close.length < 80) continue;\n    addFactor(b, f);\n"],
  [V1, "s.b.close[i] >= 1 &&", "s.b.close[i] * (s.b.factor?.[i] ?? 1) >= 1 &&"],
  ...[V2, V3].flatMap((f) => [
    [f, `${CUT}    b.days = b.days.map(sameText);\n`, `${CUT}    b.days = b.days.map(sameText);\n    addFactor(b, f);\n`],
    [f, "      big: (m?.cap ?? 0) >= 10_000,", "      big: (m?.cap ?? 0) >= 10_000, f: b.factor,"],
    [f, "if (!(s.c[i] >= L.minPrice)", "if (!(s.c[i] * (s.f?.[i] ?? 1) >= L.minPrice)"]]),
  [V2, VALS("s.c", "s.v"), `${VALS("s.c", "s.v")}      vals[11] *= s.f?.[i] ?? 1;\n`],
  [V3, VALS("s.cArr", "s.vArr"), `${VALS("s.cArr", "s.vArr")}      vals[11] *= s.f?.[i] ?? 1;\n`],
  [V3, "if (!(c[i] >= L.minPrice)", "if (!(c[i] * (s.f?.[i] ?? 1) >= L.minPrice)"],
  ["scripts/exploder-lib.mjs", "export function eligible(c, v, i) {", "export function eligible(c, v, i, f) {"],
  ["scripts/exploder-lib.mjs", "  if (!(c[i] >= RULE.minPrice)) return false;", "  if (!(c[i] * (f?.[i] ?? 1) >= RULE.minPrice)) return false;"],
  [EX, "    if (n < 2) continue;\n", "    if (n < 2) continue;\n    const fb = { days }; addFactor(fb, `cheap-stocks-yahoo-${m.s}.json`);\n"],
  [EX, "!L.eligible(c, v, k)", "!L.eligible(c, v, k, fb.factor)"],
  [EX, "      rows.close.push(c[k]);\n", "      rows.close.push(c[k] * (fb.factor?.[k] ?? 1));\n"],
  [EX, "      rows.vals.push(L.companyValues(c, v, k, spyA, fundA));\n", "      const vals = L.companyValues(c, v, k, spyA, fundA); vals[11] *= fb.factor?.[k] ?? 1; rows.vals.push(vals);\n"],
  [EX, "scores[r] = L.scoreOf(fit.coef, rowDesign(r));", "scores[r] = exploderScore(Object.fromEntries(EXPLODER_SCORE_IDS.map((id) => [id, groupsById.get(id)[r] + 1]).filter(([, g]) => g > 0)));"],
  [EX, "  if (!ok) throw new Error(", "  if (!ok && false) throw new Error("],
  [TH, "  const { days, high, low, close, volume } = bars;\n", "  const { days, high, low, close, volume } = bars; addFactor(bars, f);\n"],
  [TH, "    if (!(c >= 1)) continue;\n", "    if (!(c * (bars.factor?.[i] ?? 1) >= 1)) continue;\n"],
  [SQ, "    if (!b || b.close.length < 80) continue;\n", "    if (!b || b.close.length < 80) continue;\n    addFactor(b, f);\n"],
  [SQ, "s.b.close[i] >= 1 &&", "s.b.close[i] * (s.b.factor?.[i] ?? 1) >= 1 &&"],
  [M8, `import { squeezeRebuiltHistory } from "../src/lib/squeeze-rebuilt-results.ts";`, `import { round3dResults } from "../src/lib/tests3/round3d-results.ts";\nconst squeezeRebuiltHistory = { likely: { upRate: round3dResults.squeeze.traded.rebuilt.up } };`],
  [M8, "- 1 - costAt(entryPx);", "- 1 - costAt(entryPx * (s.b.factor?.[i + 1] ?? 1));"],
  [M8, "- 1 - 2 * costAt(entryPx);", "- 1 - 2 * costAt(entryPx * (s.b.factor?.[i + 1] ?? 1));"],
  ["src/lib/squeeze-v2.ts", "export function fitLogisticMulti(", `import { steadyFit } from "./tests3/steady-fit.ts";
export function fitLogisticMulti(groups: any, l2: number = V2_LINES.l2): V2Fit { const f = steadyFit(groups, { l2 }); if (!f.settled) throw new Error("a fit did not settle: " + f.why); return { a: f.a, w: f.w }; }
export function fitFullSteps(`],
];
const LINKS = /^(cheap-stocks-yahoo-.*|explosive|exploder|exploder-splits|breakout|squeeze-shortvol|earnings-swing-nasdaq|earnings-surprise\.json|below-line-swing-yahoo-SPY\.json)$/;
const STEPS = { v1: [V1], v2: [V2], life: [V2, "--lifecycle"], v3: [V3], exits: [EX], header: [TH], m8: [M8] };

const [mode, step] = process.argv.slice(2), WORK = process.env.TESTS3C_WORK;
if (/^(plain|traded)$/.test(mode ?? "") && WORK) {
  mkdirSync(WORK, { recursive: true });
  const dir = `${WORK}/rise-${mode}`, factors = factorFile(process.env.TESTS3_PARTS, WORK), fits = `${WORK}/rise-fits-${mode}-${step}.txt`;
  if (step === "copy") {
    codeCopy(dir, [], process.env.TESTS3C_KEPT, LINKS);
    // The studies' own list of stocks: twelve preferred shares and notes left it on 20 December, after they had run.
    writeFileSync(`${dir}/src/lib/cheap-universe-data.ts`, execFileSync("git", ["show", "9aa917d81:src/lib/cheap-universe-data.ts"], { maxBuffer: 1e8 }));
    patched(dir, [...BOTH, FIT(mode === "traded"), ...(mode === "traded" ? TRADED : [])]);
  } else if (STEPS[step]) {
    rmSync(fits, { force: true });
    const env = { ...process.env, TESTS2_FACTORS: factors, TESTS3E_FITS: fits, TESTS3E_ROWS: `${WORK}/rise-${mode}-` }; delete env.PULSE_CACHE; delete env.CACHE_DIR;
    const [file, ...args] = STEPS[step];
    execFileSync(process.execPath, ["--max-old-space-size=1500", "--import", "./scripts/no-real-fetch.mjs", "--experimental-strip-types", `${dir}/${file}`, ...args, ...(step === "m8" ? [`${WORK}/rise-${mode}-m8.json`] : [])], { cwd: dir, env, stdio: "inherit" });
  }
}
