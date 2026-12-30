// buytest2: how far the prices of the 19 open tests marked "could decide it" are from what a person could have had
// (2026-12-30-buytest2-open-test-cautions). Past dates only; stand-in trades priced twice, the test's way and the
// bench's way; ONLY the difference leaves this script. No row of an open test is read and none of them changes.
//   node --max-old-space-size=2500 --experimental-strip-types scripts/buytest2-cautions.mjs <kept charts dir> <sig24 readings> <rise list dir> <research/buytest/round2-cautions.json>
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { priceCall } from "../src/lib/buytest/bench.ts";
import { usualDollars } from "../src/lib/rise/rises.ts";
import { LAST, NIGHT, chartWorld } from "./buytest2-lib.mjs";

export const ID = "2026-12-30-buytest2-open-test-cautions", MOST = 3000;
const has = (x) => x > 0, mean = (a) => a.reduce((p, q) => p + q, 0) / a.length, mid = (a) => { const v = [...a].sort((p, q) => p - q); return v[v.length >> 1]; };
/** One mean a day first, as the bench counts. */
const byDay = (rows, k) => { const d = new Map(); for (const r of rows) d.set(r.t, [...(d.get(r.t) ?? []), r[k]]); return mean([...d.values()].map(mean)); };

/**
 * One trade priced twice. `x`: { from: sessions back from the seen close the test starts at (0 = the gone close),
 * hold, seen: at the close ("close") or before the open ("open"), best: true counts the best close, cost: the test's }.
 * The way out is the same close for both unless `best`.
 */
export function twice(w, name, t, x) {
  const n = w.names.get(name), spy = w.names.get("SPY"), open = w.open[t + 1];
  const b = priceCall(w, { id: "x", name, seenAt: x.seen === "open" ? open - 3_600_000 : w.close[t] + NIGHT, hold: x.hold });
  if (b.state !== "bought" || b.exit !== "time" || b.e !== t + 1) return null;
  const s = t - (x.from ?? 0), p = n.c[s], z = b.last;
  if (!has(p) || !has(spy.c[s])) return null;
  let q = n.c[z];
  if (x.best) for (let i = t + 1; i <= z; i++) if (n.c[i] > q) q = n.c[i];
  const sold = n.c[z] / p - 1, wayOut = q / p - 1 - sold, start = sold - (spy.c[z] / spy.c[s] - 1) - (b.before - b.spy), cost = b.before - b.after - x.cost(n.traded[t]);
  const side = x.short ? -1 : 1;
  return { t, start: side * start, cost, wayOut, all: side * start + cost + wayOut };
}
const point = (v) => Math.round(1000 * v) / 10;
export function tell(rows) {
  return { trades: rows.length, days: new Set(rows.map((r) => r.t)).size, points: point(byDay(rows, "all")), fromTheStart: point(byDay(rows, "start")), fromTheCost: point(byDay(rows, "cost")), fromTheWayOut: point(byDay(rows, "wayOut")), halfMoveMoreThan: point(mid(rows.map((r) => Math.abs(r.start)))) };
}

export const CANNOT = {
  "2026-12-20-media7-pdufa-runup-forward": "The drug makers whose shares halted or vanished before a decision are not in the stored prices, and they are where the loss is.",
  "2026-12-07-commodity-shock-headlines-forward": "Prices by contract are not stored, so the jump when one contract replaces another cannot be taken out.",
  "2026-12-12-shortage-tightness-forward": "Prices by contract are not stored, so the jump when one contract replaces another cannot be taken out.",
  "2026-12-07-explosive-direction-commodity-forward": "Prices by contract are not stored, so the jump when one contract replaces another cannot be taken out.",
  "2026-12-07-crypto-dev-forward": "Past prices of the coins it flags, and of coins that died, are not stored.",
  "2026-12-12-bestbets-lockin-forward": "How many shares were on offer on both sides at one moment is not stored for past pairs.",
  "2026-12-19-bets6-ladder-forward": "How many shares were on offer on both sides at one moment is not stored for past pairs.",
};

/** The stand-ins: which stored past trades stand for each test, and the test's own way of pricing them. */
export function plans(w, buys, news) {
  const T = w.days.length, names = [...w.names.keys()].filter((s) => s !== "SPY"), D = new Map(names.map((s) => { const n = w.names.get(s); return [s, usualDollars(n.c, n.vol)]; })), days = [];
  for (let t = 126; t + 2 < T; t += 5) days.push(t);
  const pick = (ok) => days.flatMap((t) => names.filter((s) => { const n = w.names.get(s); return has(n.c[t]) && ok(n, t, D.get(s)[t]); }).map((s) => [s, t]));
  const none = () => 0, flat = (k) => () => k, high = (n, t, k) => { let m = 0; for (let i = t - k; i < t; i++) if (n.c[i] > m) m = n.c[i]; return n.c[t] >= m && m > 0; };
  const cheap = pick((n, t, d) => n.c[t] >= 1 && n.c[t] < 10 && d >= 1e6), newHigh = pick((n, t, d) => d >= 1e6 && high(n, t, 60)), up = ([s, t]) => w.names.get(s).c[t] > w.names.get(s).c[t - 1];
  const weak = days.flatMap((t) => { const v = names.flatMap((s) => { const n = w.names.get(s); return has(n.c[t]) && has(n.c[t - 126]) && D.get(s)[t] >= 5e6 ? [[s, n.c[t] / n.c[t - 126]]] : []; }).sort((a, b) => a[1] - b[1]); return v.slice(0, Math.floor(v.length / 5)).map(([s]) => [s, t]); });
  const busy = pick((n, t, d) => d >= 5e7 && n.vol[t] >= 2 * (d / n.c[t]) && n.c[t] > n.c[t - 1]), upNext = ([s, t]) => w.names.get(s).o[t + 1] > w.names.get(s).c[t];
  return {
    "2026-12-20-screener2-wide-indicator-forward": { standIn: "the same rule's past BUY readings on kept stocks trading $1M to $20M a day", picks: buys.filter(([s, t]) => D.get(s)?.[t] >= 1e6 && D.get(s)[t] < 2e7), ways: [{ hold: 20, cost: (p) => (p < 5 ? 0.01 : 0.005) }] },
    "2026-12-22-ratings6-lag-short-forward": { standIn: "the fifth of kept stocks that did worst over six months, sold short", picks: weak, ways: [{ hold: 60, short: true, cost: (p) => (p < 5 ? 0.01 : 0.005) }], alsoMissing: "Priced over 60 sessions, not its 120, because dividends are not stored for these stocks. What a short seller pays to borrow the shares, and in dividends, is not in this figure." },
    "2026-12-02-cheap-growth-forward": { standIn: "every kept stock from $1 to $10 trading $1M a day or more", picks: cheap, ways: [{ hold: 60, best: true, cost: none }] },
    "2026-12-07-cheap-accel-forward": { standIn: "every kept stock from $1 to $10 trading $1M a day or more", picks: cheap, ways: [20, 60].map((hold) => ({ hold, best: true, cost: none })) },
    "2026-12-13-under10-setup-forward": { standIn: "every kept stock from $1 to $10 trading $1M a day or more", picks: cheap, ways: [20, 60].map((hold) => ({ hold, cost: (p) => (p < 2 ? 0.01 : 0.005) })) },
    "2026-12-05-breakout-rules-forward": { standIn: "kept stocks closing at a 60-session high", picks: newHigh, ways: [{ hold: 60, best: true, cost: none }], alsoMissing: "Its coins and commodities are not in this figure." },
    "2026-12-07-buying-windows-forward": { standIn: "kept stocks closing at a 60-session high, held 20 sessions", picks: newHigh, ways: [{ hold: 20, cost: none }], alsoMissing: "Its funds, coins and commodities are not in this figure." },
    "2026-12-07-news-press-events-forward": { standIn: "company news filings of kept stocks, from the close of the filing's day", picks: news, ways: [1, 5, 20].map((hold) => ({ hold, cost: none })) },
    "2026-12-14-sentiment4-event-study": { standIn: "company news filings of kept stocks that rose on the filing's day, as good news that agrees with the jump", picks: news.filter(up), ways: [1, 5, 20].map((hold) => ({ hold, from: 1, cost: flat(0.002) })), alsoMissing: "A headline that did not move the price would add less, so this is the high side." },
    "2026-12-14-media6-entity-features-forward": { standIn: "company news filings of kept stocks that opened higher the next day, as a good reading that agrees with the move", picks: news.filter(upNext), ways: [{ hold: 5, seen: "open", cost: flat(0.002) }], alsoMissing: "A reading that did not move the price would add less, so this is the high side." },
    "2026-12-07-drivers-readings-forward": { standIn: "every kept stock from $1 to $10 trading $1M a day or more", picks: cheap, ways: [5, 20].map((hold) => ({ hold, cost: flat(0.005) })) },
    "2026-12-02-options-unusual-forward": { standIn: "kept stocks trading $50M a day or more that rose on twice their usual volume", picks: busy, ways: [{ hold: 5, cost: none }], alsoMissing: "Past option volumes are not stored, so share volume stands in." },
  };
}
export const price = (w, plan) => plan.ways.map((x) => { const all = plan.picks.filter(([, t]) => t + x.hold < w.days.length), step = Math.max(1, Math.floor(all.length / MOST)); return { hold: x.hold, ...tell(all.filter((_, i) => i % step === 0).flatMap(([s, t]) => twice(w, s, t, x) ?? [])) }; });

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const [cache, readings, list, out] = process.argv.slice(2);
  if (!out) { console.error("usage: buytest2-cautions.mjs <charts dir> <readings> <list dir> <out.json>"); process.exit(2); }
  const entry = JSON.parse(readFileSync(new URL("../research/register.json", import.meta.url), "utf8")).entries.find((x) => x.id === ID); if (!entry) throw new Error("not registered");
  const w = chartWorld(cache, "2021-06-01"), at = new Map(w.days.map((d, i) => [d, i])), board = JSON.parse(readFileSync(`${list}/board.json`, "utf8")).days, events = JSON.parse(readFileSync(`${list}/events.json`, "utf8")).events;
  const buys = readFileSync(readings, "utf8").split("\n").flatMap((l) => { const [s, d, r] = l.split("|"); return r === "buy" && at.has(d) && w.names.has(s) ? [[s, at.get(d)]] : []; });
  const news = Object.entries(events).flatMap(([s, k]) => (w.names.has(s) ? [...new Set([...(k["other-news"] ?? []), ...(k.agreement ?? [])])].flatMap((i) => { const t = at.get(board[i]); return t > 0 && t + 2 < w.days.length ? [[s, t]] : []; }) : [])).sort((a, b) => a[1] - b[1] || (a[0] < b[0] ? -1 : 1));
  const tests = {};
  for (const [id, p] of Object.entries(plans(w, buys, news))) { tests[id] = { standIn: p.standIn, ...(p.alsoMissing ? { alsoMissing: p.alsoMissing } : {}), differences: price(w, p) }; console.log(id, JSON.stringify(tests[id].differences)); }
  for (const [id, missing] of Object.entries(CANNOT)) tests[id] = { cannot: missing };
  const used = JSON.parse(readFileSync(new URL("../research/buytest/open-buy-tests.json", import.meta.url), "utf8")).tests.filter((x) => x.matters === "big").map((x) => x.id);
  if (used.length !== Object.keys(tests).length || used.some((x) => !tests[x])) throw new Error("not the 19");
  writeFileSync(out, `${JSON.stringify({ registerId: ID, ranAt: new Date().toISOString(), from: w.days[126], to: LAST, about: "Points by which the test's way of pricing reads better than what a person could have had, on past stand-in trades, one mean a day. Differences only. No row of an open test was read.", tests }, null, 1)}\n`);
}
