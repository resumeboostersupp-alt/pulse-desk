// rise7 (2026-12-30-rise7-after-rises-with-no-cause): what followed the one-day rises with nothing we could name by that
// evening, over 5, 21 and 63 sessions from the next open. Bought, paid for and set beside like stocks and SPY by the shared
// bench (buytest/bench.ts), which picks the like stocks itself at the close of the day of the rise.
//   node --max-old-space-size=2600 --experimental-strip-types scripts/rise7-after.mjs power <list dir right> <rows main> <counts.json> <out.json>    ordinary days of the same stocks only
//   node ... scripts/rise7-after.mjs score <list dir right> <rows main> <counts.json> <out.json> [<calls.json>]    once, after the entry
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import * as A from "../src/lib/rise/after.ts";
import * as B from "../src/lib/buytest/bench.ts";
import * as L from "../src/lib/rise/like.ts";
import { bhAdjust } from "../src/lib/multiple-testing.ts";
import { touchesHeldBack } from "../src/lib/rise/rises.ts";
import { boardWorld, NIGHT } from "./buytest2-lib.mjs";

export const ID = "2026-12-30-rise7-after-rises-with-no-cause", HOLDS = [5, 21, 63], HALF = "2023-01-01", LEAST = { calls: 500, days: 200 }, Q = 0.05;
const mean = (a) => (a.length ? a.reduce((p, q) => p + q, 0) / a.length : null), part = (a, f) => (a.length ? a.filter(f).length / a.length : null), mid = (a) => { const s = [...a].sort((p, q) => p - q), n = s.length; return n ? (n % 2 ? s[n >> 1] : (s[n / 2 - 1] + s[n / 2]) / 2) : null; };
/** Nothing named that could be seen by the evening of the day: a paper of the days after was not yet filed. */
export const bareAt = (joined) => { const j = joined.filter((k) => k !== "later"); return (r) => !r.news.length && !j.some((k) => r.joins.includes(k)); };

function priced(world, days, list, h, note) {
  const out = [];
  for (const { s, t } of list) {
    const r = B.priceCall(world, { id: "", name: s, seenAt: world.close[t] + NIGHT, hold: h });
    if (t + h >= days.length || days[t + h] > A.AFTER.lastDay || touchesHeldBack(days[t], days[r.last ?? t + h])) { note("touches 2023, 2024 or the newest days"); continue; }
    if (r.state !== "bought") { note(r.why ?? r.state); continue; }
    if (r.like == null) { note("fewer than three like stocks"); continue; }
    out.push({ s, t, b: r.before, c: r.after, l: r.like, m: r.spy });
  }
  return out;
}
const stat = (rows, f, h) => B.statOf(rows.map((r) => ({ a: r.t, x: f(r) })), h);

async function main([mode, dir, rowsFile, countsFile, out, callsFile]) {
  const joined = JSON.parse(readFileSync(countsFile, "utf8")).main.windows["1"].joined, bare = bareAt(joined), all = readFileSync(rowsFile, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l)).filter((r) => r.w === 1 && !r.early && r.held);
  const { m, world } = boardWorld(dir), at = new Map(m.days.map((d, i) => [d, i])), res = { registerId: ID, joinedCausesKnownThatEvening: joined.filter((k) => k !== "later") };
  world.asOf = m.days.findLastIndex((d) => d <= A.AFTER.lastDay);
  if (mode === "power") {
    const days = all.flatMap((r) => r.ordinary.filter(bare).slice(0, 1).map((o) => ({ s: r.s, t: at.get(o.d) }))), rises = all.filter(bare).map((r) => ({ s: r.s, t: at.get(r.to) }));
    res.note = "The first ordinary day drawn for each rise, with nothing named beside it. No price after a rise was read."; res.rises = rises.length; res.days = new Set(rises.map((r) => r.t)).size;
    res.halves = [rises.filter((r) => m.days[r.t] < HALF), rises.filter((r) => m.days[r.t] >= HALF)].map((l) => ({ rises: l.length, days: new Set(l.map((r) => r.t)).size })); res.h = {};
    for (const h of HOLDS) { const rows = priced(world, m.days, days, h, () => {}), s = stat(rows, (r) => r.b - r.l, h); res.h[h] = { calls: rows.length, days: s.days, meanOverLike: s.mean, error: s.error, cost: mean(rows.map((r) => r.b - r.c)), smallestLeadAlone: s.error * (L.zOf(0.95) + L.zOf(0.8)), smallestLeadStrict: s.error * (L.zOf(1 - Q / 1000) + L.zOf(0.8)) }; }
  } else {
    const entries = JSON.parse(readFileSync(new URL("../research/register.json", import.meta.url), "utf8")).entries;
    if (!entries.some((e) => e.id === ID)) throw new Error("not registered");
    if (existsSync(out)) throw new Error("scored already: a stored score is never made again");
    const list = all.filter(bare).map((r) => ({ s: r.s, t: at.get(r.to) })), kept = {};
    res.rises = list.length; res.cells = HOLDS.map((h) => {
      const left = {}, rows = priced(world, m.days, list, h, (k) => { left[k] = (left[k] ?? 0) + 1; }); kept[h] = rows;
      const buy = stat(rows, (r) => r.c - r.l, h), fall = stat(rows, (r) => r.b - r.l, h);
      const halves = [rows.filter((r) => m.days[r.t] < HALF), rows.filter((r) => m.days[r.t] >= HALF)].map((k) => ({ calls: k.length, days: new Set(k.map((r) => r.t)).size, afterCostsOverLike: stat(k, (r) => r.c - r.l, h)?.mean ?? null, afterCostsOverSpy: stat(k, (r) => r.c - r.m, h)?.mean ?? null, overLike: stat(k, (r) => r.b - r.l, h)?.mean ?? null, overSpy: stat(k, (r) => r.b - r.m, h)?.mean ?? null }));
      return { h, calls: rows.length, days: buy.days, leftOut: left, rose: part(rows, (r) => r.b > 0), fell: part(rows, (r) => r.b < 0), aheadOfLike: part(rows, (r) => r.b > r.l), aheadOfSpy: part(rows, (r) => r.b > r.m), up20: part(rows, (r) => r.b >= 0.2), down20: part(rows, (r) => r.b <= -0.2), middle: mid(rows.map((r) => r.b)), middleLike: mid(rows.map((r) => r.l)), overLike: fall.mean, error: fall.error, afterCostsOverLike: buy.mean, afterCostsOverSpy: stat(rows, (r) => r.c - r.m, h).mean, cost: mean(rows.map((r) => r.b - r.c)), pBuy: buy.p ?? 1, pFall: fall.p == null ? 1 : 1 - fall.p, halves };
    });
    const { registerPs } = await import("./sig21.mjs"), S = await import("../src/lib/sig21/study.ts"), others = [...(await registerPs(entries.filter((e) => e.id !== ID))), ...new Array(S.MANY[S.BATCH_ID]).fill(1)], adj = bhAdjust([...res.cells.flatMap((c) => [c.pBuy, c.pFall]), ...others]);
    res.family = { own: 2 * HOLDS.length, others: others.length };
    res.cells.forEach((c, k) => {
      c.buy = adj[2 * k]; c.fall = adj[2 * k + 1]; const thin = c.halves.some((x) => x.calls < LEAST.calls || x.days < LEAST.days);
      c.word = thin ? "too few to tell" : c.buy <= Q && c.halves.every((x) => x.afterCostsOverLike > 0 && x.afterCostsOverSpy > 0) ? "holds up as a rise" : c.fall <= Q && c.halves.every((x) => x.overLike < 0 && x.overSpy < 0) ? "holds up as a fall" : "did not hold up";
    });
    if (callsFile) writeFileSync(callsFile, JSON.stringify(kept));
  }
  const text = JSON.stringify(res, (k, v) => (typeof v === "number" && !Number.isInteger(v) ? Number(v.toPrecision(6)) : v), 1);
  writeFileSync(out, `${text}\n`); console.log(text);
}
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) await main(process.argv.slice(2));
