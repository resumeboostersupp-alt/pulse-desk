// sig22: published rules on the 28 coins together (register 2026-12-30-sig22-coin-cells-batch), by sig21's own study code
// and on its own calendar (New York stock market days, so a month is the same month for every market). Reads only the
// project's kept charts; asks no host.
//
//   node --experimental-strip-types scripts/sig22-coins.mjs smoke [worlds]    invented prices only
//   node --experimental-strip-types scripts/sig22-coins.mjs world <kind> <seed> <out.json>   one invented world, for the second program
//   node --experimental-strip-types scripts/sig22-coins.mjs score <out.json> [check.json]  the one reading; stops unless the entry is registered
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import * as S from "../src/lib/sig21/study.ts";
import { BATCH, COIN_CELLS } from "../src/lib/sig22/coin-cells.ts";
import { bhAdjust } from "../src/lib/multiple-testing.ts";
import { load, madeUp } from "./sig22-pages.mjs";
import { registerPs } from "./sig21.mjs";

const here = (p) => fileURLToPath(new URL(p, import.meta.url));
export const panelOfCoins = (w) => S.panelOf("K", Object.fromEntries(w.names.map((n) => [n.id, { d: n.td, c: n.tc }])), { d: w.spy.map((b) => b.day), c: w.spy.map((b) => b.close) }, { d: w.cash.d, c: w.cash.v });
export const scoreAll = (p, draws = S.SET.draws) => COIN_CELLS.map((rule, k) => S.scoreCell(rule, p, S.SET.seed + 100 + k, draws));

/** The figures both programs must agree on. */
export const brief = (cells) => Object.fromEntries(cells.map((c) => [c.cell.split(" ")[0], { months: c.whole.months, monthly: c.whole.monthly, t: c.whole.t, before: c.beforeCosts, early: c.early.monthly, earlyT: c.early.t, late: c.late.monthly, lateT: c.late.t, entries: c.entries }]));

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  if (process.argv[2] === "smoke") {
    const n = Number(process.argv[3] ?? 10), out = {}, mean = (x) => (x.length ? Math.round((x.reduce((a, b) => a + b, 0) / x.length) * 100) / 100 : null);
    for (const kind of ["none", "trends"]) {
      const rows = Object.fromEntries(COIN_CELLS.map((c) => [c, []]));
      for (let k = 0; k < (kind === "none" ? n : Math.min(n, 15)); k++) for (const r of scoreAll(panelOfCoins(madeUp("coins", kind, 500 + k)), 0)) if (r.whole.t) rows[r.cell.split(" ")[0]].push(r);
      out[kind] = Object.fromEntries(COIN_CELLS.map((c) => { const x = rows[c]; return [c, { worlds: x.length, averageTAfterCosts: mean(x.map((r) => r.whole.t)), pointsAMonthBeforeCosts: mean(x.map((r) => r.beforeCosts * 100)), standardErrorPointsAMonth: mean(x.map((r) => Math.abs(r.whole.monthly / r.whole.t) * 100)), costPointsAMonth: mean(x.map((r) => r.cost * 100)), readingsOver2: x.filter((r) => r.whole.t >= 2).length }]; }));
    }
    console.log(JSON.stringify({ about: "Invented prices only: no real price is read. none: no pattern; trends: each coin drifts for months at a time.", ...out }, null, 1));
  } else if (process.argv[2] === "world") {
    const w = madeUp("coins", process.argv[3], Number(process.argv[4]));
    writeFileSync(process.argv[5], JSON.stringify({ world: w, figures: brief(scoreAll(panelOfCoins(w), 0)) }));
  } else if (process.argv[2] === "score") {
    const entries = JSON.parse(readFileSync(here("../research/register.json"), "utf8")).entries, e = entries.find((x) => x.id === BATCH);
    if (!e) throw new Error("the batch is not in the register: register before scoring");
    const { worlds, faults } = load(), p = panelOfCoins(worlds.coins), cells = scoreAll(p), others = await registerPs(entries.filter((x) => x.id !== BATCH));
    const adj = bhAdjust([...cells.map((r) => (r.enough ? r.p : null)), ...others]);
    const out = { registerId: BATCH, entryHash: createHash("sha256").update(JSON.stringify(e)).digest("hex"), scoredAt: new Date().toISOString(), family: { m: cells.length + others.length, batch: cells.length, register: others.length }, coins: p.ids, from: p.days[0], to: p.days.at(-1), badPrints: p.dropped, faults, cells: cells.map((r, i) => ({ ...r, adjusted: Math.round(adj[i] * 1e4) / 1e4, ...S.judge(r, adj[i]) })) };
    writeFileSync(process.argv[3], JSON.stringify(out, null, 1) + "\n");
    console.log(out.cells.map((c) => `${c.cell}: ${c.verdict} (${c.why})`).join("\n"));
    if (process.argv[4]) writeFileSync(process.argv[4], JSON.stringify({ world: worlds.coins, figures: brief(cells) }));
  } else throw new Error("smoke, world or score");
}
