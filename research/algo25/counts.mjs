// algo25, counts only: how many men's college games Kalshi lists, how many hold a usable price before the game, by week,
// and how wide apart and how one-sided those prices are. Run in Actions only (read only, inside the database window):
//   node --experimental-strip-types research/algo25/counts.mjs
// Of a result only "settled yes or no" and when it was stored is kept: which way it settled is dropped on the line that
// reads it. It also calls the college basketball dry route WITHOUT go=1, which asks the outside source nothing.
import { easternDay, parseKalshiGame } from "../../src/lib/sports-slate.ts";

const base = `${process.env.SITE}/api/jobs`;
const headers = { Authorization: `Bearer ${process.env.CRON_SECRET}` };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const inWindow = () => { const s = Math.floor(Date.now() / 1000) % 1800; return s >= 20 && s < 420; };
const ms = (x) => (x == null ? null : Date.parse(x));
const num = (x) => (x == null ? null : Number(x));

async function get(url, what) {
  for (let fails = 0; ; ) {
    while (!inWindow()) await sleep(5000);
    const res = await fetch(url, { headers, signal: AbortSignal.timeout(110_000) }).catch(() => null);
    if (res?.status === 200) return res.json();
    if (++fails > 4) throw new Error(`${what}: answered ${res?.status ?? "nothing"}`);
    await sleep(15_000);
  }
}
/** One venue's rows of one table; the key order lets the read start at the series and stop after it. */
async function series(name, take) {
  let after = name === "bet_marks" ? ["kalshi", "KXNCAAMBGAME-", "2026-01-01"] : ["kalshi", "KXNCAAMBGAME-"];
  let rows = 0, pages = 0;
  for (;;) {
    const page = await get(`${base}?backup=page&table=${name}&limit=5000&after=${encodeURIComponent(JSON.stringify(after))}`, name);
    pages += 1;
    let past = false;
    for (const line of page.lines) {
      const r = JSON.parse(line);
      if (String(r.id).startsWith("KXNCAAMBGAME-")) { rows += 1; take(r); } else if (rows) past = true;
    }
    if (page.done || past || pages > 60) break;
    after = page.next;
    await sleep(300);
  }
  console.log(`${name}: ${rows} rows of the series, ${pages} pages, ${new Date().toISOString()}`);
}

const dry = await get(`${base}?mode=bp15-cbb-dry`, "dry route");
if (dry.asked !== 0) throw new Error("the dry route asked something");
console.log(JSON.stringify({ dryRoute: { asked: dry.asked, budget: dry.budget, pairs: dry.pairs } }, null, 1));

const dayStart = (day) => [4, 5].map((h) => Date.parse(`${day}T0${h}:00:00Z`)).find((t) => easternDay(t) === day && easternDay(t - 1) !== day);
const games = new Map();
const sideOf = (id) => {
  const g = parseKalshiGame(id);
  if (!g) return null;
  const event = id.slice(0, id.lastIndexOf("-"));
  if (!games.has(event)) games.set(event, { day: g.day, sides: new Map() });
  const s = games.get(event).sides;
  if (!s.has(g.code)) s.set(g.code, { settled: false, checkedAt: null, marks: [] });
  return s.get(g.code);
};
await series("bet_results", (r) => { const s = sideOf(r.id); if (s) { s.settled = r.yes === true || r.yes === false; s.checkedAt = ms(r.checked_at); } });
await series("bet_marks", (r) => { const s = sideOf(r.id); if (s) s.marks.push({ at: ms(r.marked_at), bid: num(r.bid), ask: num(r.ask) }); });

const usable = (q) => q.bid > 0 && q.ask < 1 && q.ask >= q.bid && q.ask - q.bid <= 0.1 + 1e-9;
const mondayOf = (day) => { const t = Date.parse(`${day}T12:00:00Z`); return new Date(t - ((new Date(t).getUTCDay() + 6) % 7) * 86400_000).toISOString().slice(0, 10); };
const today = easternDay(Date.now());
const weeks = {};
const pq = [], wide = [], ages = [];
for (const g of games.values()) {
  const w = (weeks[mondayOf(g.day)] ??= { listed: 0, past: 0, bothSettled: 0, priced: 0, days: new Set() });
  w.listed += 1;
  if (g.day >= today) continue;
  w.past += 1; w.days.add(g.day);
  const sides = [...g.sides.values()], cut = dayStart(g.day) + 10 * 3600_000;
  if (sides.length === 2 && sides.every((s) => s.settled)) w.bothSettled += 1;
  const last = sides.map((s) => s.marks.filter((q) => q.at < cut && usable(q)).sort((a, b) => b.at - a.at)[0]).filter(Boolean)[0];
  if (sides.length === 2 && last) { w.priced += 1; const m = (last.bid + last.ask) / 2; pq.push(m * (1 - m)); wide.push(last.ask - last.bid); ages.push((cut - last.at) / 3600_000); }
}
const mean = (xs) => (xs.length ? xs.reduce((a, x) => a + x, 0) / xs.length : null);
const med = (xs) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)] ?? null;
console.log(JSON.stringify({
  at: new Date().toISOString(), note: "counts only; which way a game ended was dropped as it was read",
  weeks: Object.fromEntries(Object.entries(weeks).sort().map(([k, w]) => [k, { ...w, days: w.days.size }])),
  priced: { games: pq.length, meanPriceTimesRest: mean(pq), meanWidth: mean(wide), medianWidth: med(wide), medianHoursBeforeTenEastern: med(ages) },
}, null, 1));
