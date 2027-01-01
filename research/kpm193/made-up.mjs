// kpm193: made-up bets with a known w, and how long each kind needs. No network, no real row.
//   node research/kpm193/made-up.mjs proof|plan [sets]
import { shareOf, wordOf } from "../../src/lib/kpm193/share.ts";
import { shareB } from "../../src/lib/kpm193/share-b.ts";
import { dice, madeUp } from "../../src/lib/kpm193/made-up.ts";
const what = process.argv[2] ?? "proof", N = Number(process.argv[3] ?? 400), d = dice(193), mean = (a) => a.reduce((x, y) => x + y, 0) / a.length, f = (x, k = 3) => x.toFixed(k).padStart(7);
/** As one would do it at first: one price, every bet a case of its own. */
function simple(rows) { let a = 0, b = 0, s = 0; for (const r of rows) { const e = r.p - r.early; a += e * (Number(r.yes) - r.early); b += e * e; } const w = a / b; for (const r of rows) { const e = r.p - r.early; s += (e * (Number(r.yes) - r.early - w * e)) ** 2; } return { w, se: Math.sqrt(s) / b }; }
const crit = (g) => 1.96 + 2.4 / (g - 1) + 2 / (g - 1) ** 2;
if (what === "proof") {
  const base = { hockey: { days: 60, units: 6, bets: 15, apart: 0.05, together: 0 }, weather: { days: 60, units: 30, bets: 6, apart: 0.1, together: 0.05 }, coins: { days: 90, units: 4, bets: 15, apart: 0.05, together: 0.5 } };
  console.log("set            true w | mean w   spread  mean error | 95 in 100 should hold: ours, every bet on its own | words PART IS REAL / NOTHING | widest gap of the two programs");
  for (const [name, k] of Object.entries(base)) for (const w of [0, 0.25, 0.5, 1]) {
    const ws = [], ses = []; let hold = 0, naive = 0, real = 0, none = 0, apart = 0;
    for (let i = 0; i < N; i++) {
      const rows = madeUp({ ...k, w, gap: 0.03, moves: 0.02 }, d), s = shareOf(rows), one = simple(rows), word = wordOf(s);
      ws.push(s.w); ses.push(s.se); if (Math.abs(s.w - w) < crit(s.days) * s.se) hold++; if (Math.abs(one.w - w) < 1.96 * one.se) naive++;
      if (word === "PART IS REAL") real++; if (word === "NOTHING WE CAN USE") none++;
      if (i < 5) { const b = shareB(rows); apart = Math.max(apart, Math.abs(b.w - s.w), Math.abs(b.se - s.se)); }
    }
    const m = mean(ws); console.log(name.padEnd(14), f(w, 2), "|", f(m), f(Math.sqrt(mean(ws.map((x) => (x - m) ** 2)))), f(mean(ses)), "|", f((100 * hold) / N, 1), f((100 * naive) / N, 1), "|", f((100 * real) / N, 1), f((100 * none) / N, 1), "|", apart.toExponential(1));
  }
  console.log("\na useless chance (true w 0): what one price says, what two prices say");
  for (const [name, x] of [["fresh, gap 1 cent", { gap: 0.01 }], ["gap 6 cents", { gap: 0.06 }], ["gap 10 cents", { gap: 0.1 }], ["old price, news of 5 cents we had", { moves: 0.05, knew: true }], ["news of 5 cents we did not have", { moves: 0.05 }]]) {
    const one = [], two = []; for (let i = 0; i < N; i++) { const rows = madeUp({ ...base.hockey, w: 0, ...x }, d); one.push(simple(rows).w); two.push(shareOf(rows).w); }
    console.log(name.padEnd(36), f(mean(one)), f(mean(two)));
  }
} else {
  // units a day and bets a unit: counts of the site on 1 January 2027 where there are any; apart: how far our chance is from the price.
  const kinds = JSON.parse((await import("node:fs")).readFileSync(new URL("./kinds.json", import.meta.url), "utf8"));
  const need = (c, target, z = 2.5 + 0.8416) => Math.ceil(((z * c) / target) ** 2);
  console.log("kind | spread of w over one day | days until 0.25 is told from 0 | 0.5 from 0 | 0.5 from 1 | days by its reading day | chance of PART IS REAL by then at w 0.13, 0.25, 0.5 | of NOTHING at w 0");
  for (const k of kinds) for (const apart of k.apart) {
    const g = { units: k.units, bets: k.bets, apart, together: k.together, gap: k.gap, moves: k.moves }, c = (w) => mean(Array.from({ length: Math.max(20, N / 10) }, () => { const s = shareOf(madeUp({ ...g, days: 150, w }, d)); return s.se * Math.sqrt(s.days); }));
    const c25 = c(0.25), c5 = c(0.5), words = (w, word) => { let n = 0; for (let i = 0; i < N; i++) if (wordOf(shareOf(madeUp({ ...g, days: k.days, w }, d))) === word) n++; return Math.round((100 * n) / N); };
    console.log([k.name, `apart ${apart}`, c25.toFixed(2), need(c25, 0.25), need(c5, 0.5), need(c5, 0.5), k.days, [0.13, 0.25, 0.5].map((w) => words(w, "PART IS REAL")).join(", "), words(0, "NOTHING WE CAN USE")].join(" | "));
  }
}
