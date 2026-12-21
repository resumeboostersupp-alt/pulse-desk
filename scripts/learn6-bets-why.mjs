// learn6 item 3 (register 2026-12-21-learn6-bets-why-study, described only): the study on the store read once.
//   curl -H "Authorization: Bearer $(cat <secret>)" "$SITE/api/jobs?bets=record&keys=bets7-judged,bets8-v3,bets5" > bets.json
//   node --experimental-strip-types scripts/learn6-bets-why.mjs bets.json > research/learn6/bets-why.json
// Aggregates only (the read is already aggregates: the frozen grid's cells and the graded record grouped by band).
import { readFileSync } from "node:fs";
import { study } from "../src/lib/bets-why.ts";

const j = JSON.parse(readFileSync(process.argv[2], "utf8"));
const judged = j.records?.["bets7-judged"];
if (!judged?.value?.grid?.cells?.length) throw new Error("no frozen grid in the read: the study stops with no result");
const r4 = (x) => (x == null || !Number.isFinite(x) ? null : Math.round(x * 1e4) / 1e4);
const s = study(judged.value.grid.cells);
const round = (g) => Object.fromEntries(Object.entries(g).map(([k, v]) => [k, typeof v === "number" && !Number.isInteger(v) ? r4(v) : v]));
// The live record by price band and hours (history kind; every subject together), sides-weighted.
const live = new Map();
for (const b of j.breakdown ?? []) {
  const k = `${b.venue}|${b.kind}|${b.band}|${b.hours}`;
  const a = live.get(k) ?? { venue: b.venue, kind: b.kind, band: b.band, hours: b.hours, graded: 0, won: 0, price: 0, mean: 0 };
  a.graded += b.graded; a.won += b.won; a.price += b.price * b.graded; a.mean += b.mean * b.graded;
  live.set(k, a);
}
const liveRows = [...live.values()].map((a) => ({ ...a, won: r4(a.won / a.graded), price: r4(a.price / a.graded), mean: r4(a.mean / a.graded) })).sort((a, b) => (a.venue + a.kind + a.band + a.hours).localeCompare(b.venue + b.kind + b.band + b.hours));
const v2 = judged.value.v2;
console.log(JSON.stringify({
  registerId: s.registerId, read: { at: new Date().toISOString(), judgedAt: judged.value.at, gridKeptAt: judged.at },
  byPrice: s.price.map(round), byHours: s.hours.map(round),
  v2Bands: v2.bands.map((b) => ({ hb: b.hb, buys: b.buys, days: b.days, hit: r4(b.hitRate), implied: r4(b.implied), edge: r4(b.hitRate != null && b.implied != null ? b.hitRate - b.implied : null), mean: r4(b.mean), cost: r4(b.hitRate != null && b.implied != null && b.mean != null ? b.hitRate - b.implied - b.mean : null), state: b.state })),
  v3: j.records?.["bets8-v3"]?.value?.line ?? null,
  live: liveRows, totals: j.totals ?? null,
  trigger: { fires: s.trigger.fires, cells: s.trigger.cells.map((c) => ({ venue: c.venue, pb: c.pb, hb: c.hb, mean: c.mean, t: c.t })), bands: s.trigger.bands.map(round) },
}, null, 1));
