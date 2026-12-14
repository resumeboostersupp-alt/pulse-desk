// media6's scorer check (register 2026-12-14-media6-scorer; workflow media6-eval.yml). Committed before its first run.
//
//   node --experimental-strip-types scripts/media6-eval.mjs pairs  PAIRS.json
//   python scripts/media6_finbert.py PAIRS.json FINBERT.json
//   node --experimental-strip-types scripts/media6-eval.mjs select PAIRS.json FINBERT.json RESULT.json
//
// DEV is the 409 "about" pairs of data/fixtures/sentiment3-pairs.json (choice only). TEST is data/fixtures/media6-
// pairs.json, labelled before any candidate ran on it. One configuration is chosen on DEV by macro-F1 (ties: accuracy,
// then the simpler candidate), each family's best likewise, and they are scored ONCE on TEST. The Loughran-McDonald
// dictionary is fetched from the authors' page at run time and kept only in the runner's cache (never committed).
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync, appendFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { LM_PAGE, dictionaryLink, downloadUrl, parseLmDictionary } from "../src/lib/filings/tone.ts";
import { LEX_GRID, lexiconStance } from "../src/lib/media6/lexicon.ts";
import { targetText } from "../src/lib/media6/target.ts";
import { coinEntity, companyEntity, macroEntity, stanceOf } from "../src/lib/sentiment-core/index.ts";

export const REGISTER_ID = "2026-12-14-media6-scorer";
const LABELS = ["positive", "negative", "neutral"];
const ORDER = { RT: 0, LT: 1, "LT+R": 2, FT: 3, "FT+R": 4 };
const TAUS = Array.from({ length: 10 }, (_, i) => Math.round((0.5 + 0.05 * i) * 100) / 100);
const MARGINS = Array.from({ length: 7 }, (_, i) => Math.round(0.1 * i * 10) / 10);

export function entityOf(cls, asset, name) {
  if (cls === "equity") return companyEntity(asset, name || asset);
  if (cls === "crypto") return coinEntity(String(asset).replace(/-USDT?$|USDT?$/i, ""), undefined);
  return macroEntity(asset);
}
const ruleCls = (cls) => (cls in { equity: 1, crypto: 1, commodity: 1, index: 1, fx: 1, rates: 1 } ? cls : "equity");

/** Accuracy, macro-F1 over the three labels, wrong-way calls, per-label precision and recall. */
export function score(rows) {
  const n = rows.length;
  const ok = rows.filter(([t, p]) => t === p).length;
  const per = {};
  for (const l of LABELS) {
    const tp = rows.filter(([t, p]) => t === l && p === l).length;
    const said = rows.filter(([, p]) => p === l).length;
    const real = rows.filter(([t]) => t === l).length;
    const prec = said ? tp / said : 0;
    const rec = real ? tp / real : 0;
    per[l] = { precision: Math.round(prec * 1e4) / 1e4, recall: Math.round(rec * 1e4) / 1e4, f1: prec + rec ? (2 * prec * rec) / (prec + rec) : 0, said, real };
  }
  const macroF1 = LABELS.reduce((a, l) => a + per[l].f1, 0) / LABELS.length;
  const wrongWay = rows.filter(([t, p]) => (t === "positive" && p === "negative") || (t === "negative" && p === "positive")).length;
  return { n, accuracy: n ? Math.round((ok / n) * 1e4) / 1e4 : 0, macroF1: Math.round(macroF1 * 1e4) / 1e4, wrongWay, per };
}

/** Exact two-sided McNemar p on the pairs where exactly one reader is right. */
export function mcnemar(truth, a, b) {
  let ab = 0;
  let ba = 0;
  truth.forEach((t, i) => {
    if (a[i] === t && b[i] !== t) ab++;
    else if (a[i] !== t && b[i] === t) ba++;
  });
  const m = ab + ba;
  if (!m) return { aOnly: ab, bOnly: ba, p: 1 };
  const k = Math.min(ab, ba);
  let lc = 0;
  const logC = (n, r) => {
    let s = 0;
    for (let i = 1; i <= r; i++) s += Math.log(n - r + i) - Math.log(i);
    return s;
  };
  for (let i = 0; i <= k; i++) lc += Math.exp(logC(m, i) - m * Math.log(2));
  return { aOnly: ab, bOnly: ba, p: Math.min(1, 2 * lc) };
}

export function buildPairs(dev, test) {
  const out = [];
  const add = (p, split, title, snippet) => {
    const e = entityOf(p.cls, p.asset, p.name);
    if (!e) return;
    const tgt = targetText(title, e);
    out.push({ k: `${split}:${p.id}`, split, cls: p.cls, truth: p.stance, title, snippet: snippet ?? null, target: tgt.text, targeted: tgt.targeted, R: stanceOf(ruleCls(p.cls), title, snippet).stance, RT: stanceOf(ruleCls(p.cls), tgt.text, snippet).stance });
  };
  for (const p of dev.pairs) if (p.relevance === "about" && p.stance) add(p, "dev", p.title, p.snippet);
  for (const p of test.pairs) if (p.label && p.label !== "not about") add({ ...p, stance: p.label }, "test", p.title, null);
  return out;
}

const decideModel = (pp, pn, rules, mode, tau, margin) => {
  if (mode === "rules-first" && rules !== "neutral") return rules;
  if (pp >= tau && pp - pn >= margin) return "positive";
  if (pn >= tau && pn - pp >= margin) return "negative";
  return "neutral";
};

/** Every configuration's predictions for every pair, as functions of the pair. */
export function configurations(lists, probs) {
  const out = [{ cand: "RT", settings: {}, predict: (p) => p.RT }];
  if (lists) {
    for (const s of LEX_GRID) {
      out.push({ cand: "LT", settings: s, predict: (p) => lexiconStance(p.target, p.snippet, lists, s).stance });
      out.push({ cand: "LT+R", settings: s, predict: (p) => (p.R !== "neutral" ? p.R : lexiconStance(p.target, p.snippet, lists, s).stance) });
    }
  }
  if (probs) {
    for (const mode of ["model", "rules-first"]) for (const tau of TAUS) for (const margin of MARGINS) {
      out.push({ cand: mode === "model" ? "FT" : "FT+R", settings: { tau, margin }, predict: (p) => { const r = probs[p.k]; return r ? decideModel(r[0], r[1], p.R, mode, tau, margin) : "neutral"; } });
    }
  }
  return out;
}

export function choose(pairs, configs, filter = () => true) {
  const dev = pairs.filter((p) => p.split === "dev");
  let best = null;
  for (const c of configs.filter(filter)) {
    const s = score(dev.map((p) => [p.truth, c.predict(p)]));
    const key = [s.macroF1, s.accuracy, -ORDER[c.cand]];
    if (!best || key[0] > best.key[0] || (key[0] === best.key[0] && (key[1] > best.key[1] || (key[1] === best.key[1] && key[2] > best.key[2])))) best = { key, c, dev: s };
  }
  return best;
}

export function judge(pairs, cfg) {
  const test = pairs.filter((p) => p.split === "test");
  const rows = test.map((p) => [p.truth, cfg.predict(p)]);
  const byClass = {};
  for (const c of [...new Set(test.map((p) => p.cls))].sort()) byClass[c] = score(test.filter((p) => p.cls === c).map((p) => [p.truth, cfg.predict(p)]));
  return { test: score(rows), byClass };
}

/** The register's pass rule. */
export function passes(chosen, r) {
  if (chosen.n < 200) return { verdict: "too few to tell", why: `${chosen.n} test pairs (200 needed)` };
  const f1 = chosen.macroF1 >= r.macroF1 + 0.03;
  const ww = chosen.wrongWay <= r.wrongWay + Math.ceil(0.01 * chosen.n);
  return { verdict: f1 && ww ? "passed" : "did not pass", why: `macro-F1 ${chosen.macroF1} vs rules ${r.macroF1} (+0.03 needed: ${f1 ? "met" : "not met"}); wrong-way ${chosen.wrongWay} vs rules ${r.wrongWay} (at most +${Math.ceil(0.01 * chosen.n)}: ${ww ? "met" : "not met"})` };
}

const sha = (s) => createHash("sha256").update(s).digest("hex");

async function loadLists() {
  const dir = process.env.MEDIA6_LM_DIR ?? join(homedir(), ".cache", "media6-lm");
  const file = join(dir, "lm-dict.csv");
  try {
    if (existsSync(file) && (Date.now() - statSync(file).mtimeMs) / 86_400_000 < 30) {
      const kept = readFileSync(file, "utf8");
      const d = parseLmDictionary(kept);
      if (d) return { lists: d, info: { source: "Actions cache", sha: sha(kept), words: d.words, positive: d.positive.size, negative: d.negative.size } };
    }
    const ua = { "User-Agent": "pulse-desk-media6-check (personal, non-commercial research)" };
    const page = await fetch(LM_PAGE, { headers: ua, signal: AbortSignal.timeout(30_000) });
    if (!page.ok) throw new Error(`the authors' page answered ${page.status}`);
    const id = dictionaryLink(await page.text());
    if (!id) throw new Error("no MasterDictionary .csv link on the authors' page");
    await new Promise((r) => setTimeout(r, 2_000));
    const res = await fetch(downloadUrl(id), { headers: ua, signal: AbortSignal.timeout(120_000) });
    if (!res.ok) throw new Error(`the download answered ${res.status}`);
    const csv = await res.text();
    const d = parseLmDictionary(csv);
    if (!d || !d.positive.size || !d.negative.size) throw new Error("the download is not the master dictionary");
    mkdirSync(dir, { recursive: true });
    writeFileSync(file, csv);
    return { lists: d, info: { source: "authors' page", sha: sha(csv), words: d.words, positive: d.positive.size, negative: d.negative.size } };
  } catch (e) {
    return { lists: null, info: { note: `lexicon family not run: ${String(e?.message ?? e).slice(0, 160)}` } };
  }
}

const describe = (c) => `${c.cand}${Object.keys(c.settings).length ? ` ${Object.entries(c.settings).map(([k, v]) => `${k} ${v}`).join(", ")}` : ""}`;

async function select(pairsFile, finbertFile, outFile) {
  const pairs = JSON.parse(readFileSync(pairsFile, "utf8")).pairs;
  const fb = existsSync(finbertFile) ? JSON.parse(readFileSync(finbertFile, "utf8")) : null;
  const probs = fb && !fb.excluded && fb.rows && Object.keys(fb.rows).length ? fb.rows : null;
  const { lists, info } = await loadLists();
  const configs = configurations(lists, probs);
  const test = pairs.filter((p) => p.split === "test");
  const R = { test: score(test.map((p) => [p.truth, p.R])), dev: score(pairs.filter((p) => p.split === "dev").map((p) => [p.truth, p.R])) };
  const chosen = choose(pairs, configs);
  const fam = {
    lexicon: lists ? choose(pairs, configs, (c) => c.cand.startsWith("LT")) : null,
    model: probs ? choose(pairs, configs, (c) => c.cand.startsWith("FT")) : null,
    rulesTargeted: choose(pairs, configs, (c) => c.cand === "RT"),
  };
  const report = (b) => (b ? { config: describe(b.c), cand: b.c.cand, settings: b.c.settings, dev: b.dev, ...judge(pairs, b.c), mcnemarVsRules: mcnemar(test.map((p) => p.truth), test.map((p) => b.c.predict(p)), test.map((p) => p.R)) } : null);
  const ch = report(chosen);
  const verdict = passes(ch.test, R.test);
  const res = {
    registerId: REGISTER_ID,
    ranAt: new Date().toISOString(),
    pairs: { dev: pairs.filter((p) => p.split === "dev").length, test: test.length, testTargeted: test.filter((p) => p.targeted).length, testByClass: Object.fromEntries([...new Set(test.map((p) => p.cls))].sort().map((c) => [c, test.filter((p) => p.cls === c).length])), testByLabel: Object.fromEntries(LABELS.map((l) => [l, test.filter((p) => p.truth === l).length])) },
    dictionary: info,
    model: fb ? { model: fb.model, revision: fb.revision, license: fb.license, excluded: fb.excluded ?? null, headlinesPerSecond: fb.headlinesPerSecond ?? null } : { note: "model family not run (no output)" },
    rules: { ...R, byClass: Object.fromEntries([...new Set(test.map((p) => p.cls))].sort().map((c) => [c, score(test.filter((p) => p.cls === c).map((p) => [p.truth, p.R]))])) },
    chosen: ch,
    families: { lexicon: report(fam.lexicon), model: report(fam.model), rulesTargeted: report(fam.rulesTargeted) },
    verdict: verdict.verdict,
    why: verdict.why,
  };
  writeFileSync(outFile, JSON.stringify(res, null, 1));
  const line = (name, x) => (x ? `| ${name} | ${x.config ?? "-"} | ${x.dev.accuracy} / ${x.dev.macroF1} | ${x.test.accuracy} / ${x.test.macroF1} | ${x.test.wrongWay}/${x.test.n} | ${x.mcnemarVsRules ? x.mcnemarVsRules.p.toFixed(3) : "-"} |` : `| ${name} | not run | | | | |`);
  const md = [
    `## media6 scorer check (${REGISTER_ID})`,
    `**Verdict: ${res.verdict}** (${res.why})`,
    `Pairs: dev ${res.pairs.dev}, test ${res.pairs.test} (${res.pairs.testTargeted} targeted); test by class ${JSON.stringify(res.pairs.testByClass)}; by label ${JSON.stringify(res.pairs.testByLabel)}`,
    "| reader | settings | dev acc / macro-F1 | test acc / macro-F1 | test wrong-way | McNemar p vs rules |",
    "|---|---|---|---|---|---|",
    `| rules v3 (R) | - | ${R.dev.accuracy} / ${R.dev.macroF1} | ${R.test.accuracy} / ${R.test.macroF1} | ${R.test.wrongWay}/${R.test.n} | - |`,
    line("chosen", ch),
    line("rules, targeted (RT)", res.families.rulesTargeted),
    line("lexicon family best", res.families.lexicon),
    line("model family best", res.families.model),
    `Dictionary: ${JSON.stringify(info)}`,
    `Model: ${JSON.stringify(res.model)}`,
  ].join("\n");
  console.log(md);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${md}\n`);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const [mode, a, b, c] = process.argv.slice(2);
  if (mode === "pairs") {
    const dev = JSON.parse(readFileSync(new URL("../data/fixtures/sentiment3-pairs.json", import.meta.url), "utf8"));
    const test = JSON.parse(readFileSync(new URL("../data/fixtures/media6-pairs.json", import.meta.url), "utf8"));
    const pairs = buildPairs(dev, test);
    writeFileSync(a ?? "media6-pairs.json", JSON.stringify({ pairs }));
    console.log(`${pairs.length} pairs: dev ${pairs.filter((p) => p.split === "dev").length}, test ${pairs.filter((p) => p.split === "test").length}`);
  } else if (mode === "select") await select(a, b, c ?? "media6-result.json");
  else throw new Error("mode: pairs or select");
}
