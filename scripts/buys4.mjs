// buys4: the round's two history studies, registered and pushed before this script existed (registers
// 2026-12-27-buys4-laggard-veto-history and -no-call-history). GitHub Actions only (.github/workflows/buys4-run.yml); no
// market-data host is asked. The deployed stores are read once per run by scripts/learn-wl-challenger.mjs fetch; raw rows
// stay in the runner and are deleted, and only aggregate results leave it. Rows, facts, outcomes and the 120-session
// chance are buys1's own (scripts/buys1.mjs readDates).
//
//   node ... scripts/buys4.mjs run <out>
//   LEARN_SMOKE=1 LEARN_SMOKE_DAYS=2200 ... on made-up random walks (mechanics only; marked smoke)
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import * as W from "../src/lib/learn/wl-model.ts";
import * as C from "../src/lib/learn/wl-challengers.ts";
import * as Q from "../src/lib/learn/learn2.ts";
import * as B from "../src/lib/buys1/study.ts";
import * as S from "../src/lib/buys4/study.ts";
import * as T from "./learn-wl-train.mjs";
import * as X from "./learn-wl-challenger.mjs";
import { buildRows as buildRows2 } from "./learn2-wl.mjs";
import { assemble } from "./learn3.mjs";
import { chanceMap } from "./learn5.mjs";
import { byKOf, otherPs, readDates } from "./buys1.mjs";

const here = (p) => fileURLToPath(new URL(p, import.meta.url));
const SMOKE = process.env.LEARN_SMOKE === "1";
const t0 = Date.now();
const log = (...a) => console.log(`${Math.round((Date.now() - t0) / 1000)}s`, ...a);
/** Every number in a result to six decimals. */
const tidy = (x) => (typeof x === "number" ? (Number.isFinite(x) ? Math.round(x * 1e6) / 1e6 : null) : Array.isArray(x) ? x.map(tidy) : x && typeof x === "object" ? Object.fromEntries(Object.entries(x).map(([k, v]) => [k, tidy(v)])) : x);
const { veto: V, noCall: N } = S.B4;

function entryHash(id) {
  if (SMOKE) return "smoke";
  const e = JSON.parse(readFileSync(here("../research/register.json"), "utf8")).entries.find((x) => x.id === id);
  if (!e) throw new Error(`register entry ${id} is missing: register before running`);
  return createHash("sha256").update(JSON.stringify(e)).digest("hex");
}

/** Every other cell of the register, with buys1's 48 and buys2's 3 at their own p. */
async function otherCells() {
  const ps = await otherPs();
  if (SMOKE) return ps;
  const drop = () => { const i = ps.lastIndexOf(1); if (i >= 0) ps.splice(i, 1); };
  drop(); drop(); drop(); // this round's two entries and buys2's revenue entry, each counted as one 1 by otherPs
  const { buys1Results: b1 } = await import("../src/lib/buys1/results.ts");
  for (const c of b1.why.cells) ps.push(c.confirmation.p ?? 1);
  ps.push(Math.max(b1.strict.confirmation.spy.p ?? 1, b1.strict.confirmation.any.p ?? 1));
  const { buys2Revenue: b2 } = await import("../src/lib/learn/buys2-results.ts");
  for (const c of b2.cells) ps.push(Math.max(c.confirmation.d.p ?? 1, c.confirmation.g.p ?? 1));
  return ps;
}

const yearsOf = (dates) => [...new Set(dates.map((d) => d.day.slice(0, 4)))];

function vetoStudy(dates, P) {
  const h = V.h, minC = SMOKE ? 10 : undefined;
  const at = (q, hh, per, only) => S.vetoStat(S.vetoDates(dates, q, hh, per, only, minC), hh);
  const tried = V.cuts.map((q) => ({ q, ...at(q, h, P.D) }));
  const chosen = S.chooseCut(tried.map((x) => ({ q: x.q, t: x.gain.t })));
  const cells = [0.1, chosen].filter((q) => q != null).map((q) => {
    const ds = S.vetoDates(dates, q, h, P.C, undefined, minC);
    return {
      id: `L${Math.round(q * 100)}`, q, confirmation: S.vetoStat(ds, h), placebo: S.vetoPlacebo(ds, h, SMOKE ? 50 : undefined),
      described: { 20: { discovery: at(q, 20, P.D), confirmation: at(q, 20, P.C) }, 60: { discovery: at(q, 60, P.D), confirmation: at(q, 60, P.C) }, easyToTrade: { discovery: at(q, h, P.D, S.easyRow), confirmation: at(q, h, P.C, S.easyRow) } },
      years: yearsOf(dates).map((y) => { const s = S.vetoDates(dates, q, h, { from: `${y}-01-01`, to: `${y}-12-31` }, undefined, minC); const x = S.vetoStat(s, h); return { year: y, dates: x.dates, buys: x.buys, leftOut: x.leftOut, kept: x.dates ? s.reduce((a, d) => a + d.kept.reduce((p, v) => p + v, 0) / d.kept.length, 0) / s.length : null, all: x.allSpy }; }).filter((x) => x.dates),
    };
  });
  const newest = dates.filter((d) => S.cutOf(d, 0.1, minC) != null).slice(-12).map((d) => { const cut = S.cutOf(d, 0.1, minC); const b = d.rows.filter((r) => r.buy && r.chance120 != null); return { day: d.day, buys: b.length, laggards: b.filter((r) => r.chance120 < cut).length }; });
  return { tried, chosen, cells, newest };
}

function noCallStudy(dates, P) {
  const HS = [20, 60, 120];
  const facts = S.dayFacts(dates, HS);
  const stat = (f, id, h, per, key) => { const x = S.seriesOf(f, id, h, per, key); return S.splitStat(x.v, x.silent); };
  const tried = S.NO_CALL_IDS.map((id) => ({ id, s: stat(facts, id, 20, P.D) }));
  const minSpells = SMOKE ? 1 : undefined;
  const chosen = S.chooseNoCall(tried, minSpells);
  const few = facts.filter((f) => f.y[20] == null).length;
  const out = { tried: tried.map(({ id, s }) => ({ id, qualifies: S.qualifies(s, minSpells), ...s })), chosen, fewBuysOrNoOutcome: few };
  if (!chosen) return out;
  const x = S.seriesOf(facts, chosen, 20, P.C);
  const strict = S.dayFacts(dates, HS, (r, d) => B.meets(r, d.market, ["STRONG", "MARKET", "HIGH"]), (r) => S.easyRow(r), 1);
  const easy = S.dayFacts(dates, HS, (r) => r.buy && S.easyRow(r), (r) => S.easyRow(r));
  const both = (f, h) => ({ discovery: { spy: stat(f, chosen, h, P.D), any: stat(f, chosen, h, P.D, "g") }, confirmation: { spy: stat(f, chosen, h, P.C), any: stat(f, chosen, h, P.C, "g") } });
  return {
    ...out, confirmation: S.splitStat(x.v, x.silent), any: stat(facts, chosen, 20, P.C, "g"), halves: S.halvesOf(x), placebo: S.shiftPlacebo(x, SMOKE ? 100 : undefined), from: x.days[0] ?? null, to: x.days.at(-1) ?? null,
    described: { 60: both(facts, 60), 120: both(facts, 120), strictBuy: both(strict, 20), easyToTrade: both(easy, 20) },
    years: yearsOf(dates).map((y) => ({ year: y, ...stat(facts, chosen, 20, { from: `${y}-01-01`, to: `${y}-12-31` }) })).map(({ year, dates: n, silent, always, spoken, quiet }) => ({ year, dates: n, silent, always, spoken: spoken.mean, quiet: quiet.mean })),
  };
}

async function run(outDir) {
  const hashes = Object.fromEntries(Object.values(S.IDS_B4).map((id) => [id, entryHash(id)]));
  const others = await otherCells();
  log(`the register's other cells: ${others.length}`);
  const pre = SMOKE ? null : X.readParts(process.env.LEARN_PARTS ?? "buys4-parts");
  const { panel, stores, rep } = assemble(true, pre, { versions: [4] });
  const Dc = byKOf(T.buildRows(panel));
  const day = (k) => Dc.dates[k].day, D9 = Dc.dates.at(-1).day;
  const split = SMOKE ? day(Math.floor(Dc.dates.length * 0.6)) : B.B1.discoveryTo;
  const confirmFrom = SMOKE ? split : S.B4.confirmFrom;
  // the chance, as buys1's: learn2's inputs, no gap between its halves, its family picked on dates to the end of discovery
  const caches = X.loadCaches(panel);
  const { extra } = X.makeExtra(panel, caches, stores, []);
  extra.market = null;
  if (SMOKE) extra.minNames = 30;
  const names = [...W.FEATURES, ...C.A1_STOCK, ...C.A2_STOCK], kept = new Set(Q.INPUTS);
  const cols = [...W.FEATURES.map((f, a) => (kept.has(f) ? a : -1)), ...Q.INPUTS.filter((n) => !W.FEATURES.includes(n)).map((n) => { const a = names.indexOf(n); if (a < 0) throw new Error(`input ${n} not found`); return a; })];
  const Dl = byKOf(buildRows2(panel, extra, cols));
  log("the 120-session chance, walked forward");
  const lg = T.horizon(Dl, 120, { selection: { from: "1900-01-01", to: split }, report: { from: `${split}x`, to: "9999" } });
  const { dates, left, differ } = readDates(panel, Dc, chanceMap(Dl, panel, lg));
  if (differ) throw new Error(`the five conditions and the rule disagree on ${differ} rows: the run stops with no result`);
  const mConf = panel.master.findIndex((d) => d >= confirmFrom);
  const lastD = (h) => dates.filter((d) => d.m + h + 3 < mConf).at(-1)?.day ?? "0000";
  const C1 = { from: confirmFrom, to: D9 };
  const PV = { D: { from: day(0), to: lastD(V.h) }, C: C1 }, PN = { D: { from: day(0), to: SMOKE ? lastD(N.h) : split }, C: C1 };
  log(`read ${dates.length} dates ${dates[0].day} to ${D9}; periods ${JSON.stringify({ veto: PV, noCall: PN })}; left out ${JSON.stringify(left)}`);

  const veto = vetoStudy(dates, PV), noCall = noCallStudy(dates, PN);
  const fam = B.adjusted(others, [...veto.cells.map((c) => c.confirmation.gain.p), noCall.confirmation?.p ?? 1]);
  veto.cells.forEach((c, i) => { c.bhAdjusted = fam.adj[i]; Object.assign(c, S.vetoVerdict(c.confirmation, c.placebo, fam.adj[i], SMOKE ? 3 : undefined)); });
  if (noCall.confirmation) { noCall.bhAdjusted = fam.adj.at(-1); Object.assign(noCall, S.noCallVerdict(noCall.confirmation, noCall.halves, noCall.placebo, noCall.bhAdjusted, SMOKE ? { silent: 5, spells: 1 } : undefined)); }
  else Object.assign(noCall, { verdict: "did not pass", why: "no rule qualified on the dates it was to be chosen on" });
  const allV = veto.cells.map((c) => c.verdict);
  const res = tidy({
    entries: hashes, generatedAt: new Date().toISOString(), smoke: SMOKE, family: { m: fam.m },
    data: { exportVersions: rep.exportVersions, stocks: panel.series.length, dates: dates.length, from: dates[0].day, to: D9, rows: dates.reduce((a, d) => a + d.rows.length, 0), buys: dates.reduce((a, d) => a + d.rows.filter((r) => r.buy).length, 0), leftOut: left, laggardModel: lg.chosen },
    veto: { registerId: S.IDS_B4.veto, verdict: allV.includes("passed") ? "passed" : allV.every((v) => v === "too few to tell") ? "too few to tell" : "did not pass", periods: PV, ...veto },
    noCall: { registerId: S.IDS_B4.noCall, periods: PN, ...noCall },
  });
  mkdirSync(outDir, { recursive: true });
  const text = JSON.stringify(res);
  writeFileSync(`${outDir}/buys4-results.json`, text);
  writeFileSync(`${outDir}/results.ts`, `// Generated by scripts/buys4.mjs run (registers ${Object.values(S.IDS_B4).join(", ")}). Copied from the Actions artifact unchanged.\n/* eslint-disable */\nexport const buys4Results: Record<string, any> | null = ${text};\n`);
  log(`done: veto ${res.veto.cells.map((c) => `${c.id} ${c.verdict} (${c.why})`).join("; ")}; no call ${res.noCall.chosen} ${res.noCall.verdict}: ${res.noCall.why}`);
}

const [mode, a] = process.argv.slice(2);
if (!(process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1])) { /* imported: no command */ }
else if (mode === "run") await run(a ?? "buys4-out");
else throw new Error("mode is run");
