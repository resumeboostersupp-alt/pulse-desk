// sig21: the one scoring of the batch (register 2026-12-29-sig21-empty-cells-batch), run in GitHub Actions only
// (.github/workflows/sig21-run.yml) on the site's stored closes and the kept charts. No market-data host is asked. It
// stops unless the entry is in the register and the funds' coverage equals the committed research/sig21/coverage.json.
//
//   node --experimental-strip-types scripts/sig21.mjs score <funds.json> <out-dir>
//   node --experimental-strip-types scripts/sig21.mjs smoke          made-up random walks, mechanics only
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import * as F from "../src/lib/sig21/funds.ts";
import * as S from "../src/lib/sig21/study.ts";
import { bhAdjust } from "../src/lib/multiple-testing.ts";

const here = (p) => fileURLToPath(new URL(p, import.meta.url));
const day = (n) => new Date(n * 86_400_000).toISOString().slice(0, 10);

/** Every other test the register has tried, as p values: the edge ledger's own cells, and 1 for each other tried entry. */
export async function registerPs(entries) {
  const { verdictFor } = await import("../src/lib/test-ledger.ts");
  const cells = await (await import("./edge-ledger.mjs")).family();
  const inEdge = new Set(cells.map((c) => c.registerId));
  const ps = cells.map((c) => (Number.isFinite(c.p) ? c.p : 1));
  for (const e of entries) {
    if (inEdge.has(e.id) || e.id === S.BATCH_ID) continue;
    let v = "see results file";
    try { v = (await verdictFor(e.id, entries)).verdict; } catch { /* counted as tried */ }
    if (["withdrawn", "void", "descriptive record"].includes(v)) continue;
    // An entry with many cells of its own counts once for each.
    for (let k = 0; k < (S.MANY[e.id] ?? 1); k++) ps.push(1);
  }
  return ps;
}

/** A kept chart: [day, close with dividends added back]. */
function chart(s) {
  const r = JSON.parse(readFileSync(here(`../data/cache/below-line-swing-yahoo-${s}.json`), "utf8")).filter((x) => x[1] > 0);
  if (r.length < 1000) throw new Error(`the kept chart of ${s} holds ${r.length} closes; the run stops with no result`);
  return { d: r.map((x) => x[0]), c: r.map((x) => x[1]) };
}

export async function score(funds, charts, others, draws = S.SET.draws) {
  const lists = { F: [...F.SECTOR_FUNDS, ...F.COUNTRY_FUNDS], C: F.COMMODITY_FUNDS, X: F.CURRENCY_FUNDS, B: F.BOND_FUNDS };
  const panels = {};
  for (const [g, ids] of Object.entries(lists)) {
    // Bonds, and oil (not in the store), come from the kept charts; a fund needs minCloses kept closes to be in.
    const from = g === "B" ? charts : g === "C" ? { ...funds, USO: charts.USO } : funds;
    panels[g] = S.panelOf(g, Object.fromEntries(ids.filter((s) => from[s]?.c.length >= S.SET.minCloses).map((s) => [s, from[s]])), from.SPY, charts.BIL);
    console.log(`${g}: ${panels[g].ids.length} funds, ${panels[g].days[0]} to ${panels[g].days.at(-1)}, ${panels[g].dropped} one-day moves over 60% taken out`);
  }
  const raw = S.CELLS.map(([rule, g], k) => { const r = S.scoreCell(rule, panels[g], S.SET.seed + k, draws); console.log(JSON.stringify(r)); return r; });
  const own = raw.map((r) => (r.enough ? r.p : null));
  const adj = bhAdjust([...own, ...others]).slice(0, raw.length), alone = bhAdjust(own);
  return {
    panels: Object.fromEntries(Object.entries(panels).map(([g, p]) => [g, { funds: p.ids, from: p.days[0], to: p.days.at(-1), badPrints: p.dropped }])),
    family: { m: own.length + others.length, batch: own.length, register: others.length },
    cells: raw.map((r, i) => ({ ...r, adjusted: Math.round(adj[i] * 1e4) / 1e4, adjustedInBatch: Math.round(alone[i] * 1e4) / 1e4, ...S.judge(r, adj[i]) })),
  };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  if (process.argv[2] === "smoke") {
    const r = S.rng(5), days = [];
    for (let t = Date.UTC(2010, 0, 4); days.length < 1700; t += 86_400_000) { const w = new Date(t).getUTCDay(); if (w && w < 6) days.push(new Date(t).toISOString().slice(0, 10)); }
    const walk = (sd) => { const c = [50]; for (let i = 1; i < days.length; i++) c.push(c[i - 1] * (1 + sd * (r() + r() + r() + r() - 2))); return { d: days, c, v: c.map(() => 1000 * (1 + r())) }; };
    const all = Object.fromEntries(F.ALL_FUNDS.map((s) => [s, walk(s === "BIL" ? 0.0001 : 0.015)]));
    const out = await score(all, all, Array.from({ length: 600 }, () => 1), 50);
    console.log(`smoke, made-up prices: ${out.cells.filter((c) => c.verdict === "passed").length} of ${out.cells.length} passed`);
  } else {
    const entries = JSON.parse(readFileSync(here("../research/register.json"), "utf8")).entries, e = entries.find((x) => x.id === S.BATCH_ID);
    if (!e) throw new Error("the batch is not in the register: register before scoring");
    const got = JSON.parse(readFileSync(process.argv[3], "utf8")), kept = JSON.parse(readFileSync(here("../research/sig21/coverage.json"), "utf8"));
    const funds = {};
    for (const [s, x] of Object.entries(got.funds)) {
      const k = kept.store[s];
      // The store drops its oldest days as new ones come, so the first day may move on by a little.
      if (!k || Math.abs(x.d[0] - Date.parse(k.from) / 86_400_000) > 10) throw new Error(`${s}: its first stored day is not near the one counted before the batch was registered; the run stops with no result`);
      funds[s] = { d: x.d.map(day), c: x.c, v: x.v };
    }
    const missing = Object.keys(kept.store).filter((s) => kept.store[s] && !funds[s]);
    if (missing.length) throw new Error(`counted before but not found now: ${missing.join(", ")}; the run stops with no result`);
    const out = await score(funds, Object.fromEntries([...F.BOND_FUNDS, "SPY", "BIL", "USO"].map((s) => [s, chart(s)])), await registerPs(entries));
    const res = { registerId: S.BATCH_ID, entryHash: createHash("sha256").update(JSON.stringify(e)).digest("hex"), storeReadAt: got.readAt, exportVersions: got.versions, scoredAt: new Date().toISOString(), ...out };
    writeFileSync(`${process.argv[4]}/results.json`, JSON.stringify(res, null, 1) + "\n");
    console.log(JSON.stringify(res.cells.map((c) => [c.cell, c.verdict, c.whole.monthly, c.whole.t, c.adjusted])));
  }
}
