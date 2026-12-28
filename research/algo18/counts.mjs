// algo18, counts only: for which sports do we hold how games ended, how many games, from when, how whole the list is, and
// how many have a Kalshi price kept before the start. Run in Actions only:
//   node --experimental-strip-types research/algo18/counts.mjs
// Reads bet_results, bet_marks and bet_ticks page by page through the site's read-only export, inside the database window.
// Of a result only "settled yes or no" is kept: which way it settled is dropped on the line that reads it.
import { fencesOf } from "../../src/lib/algo15/cells.ts";
import { easternDay, parseKalshiGame } from "../../src/lib/sports-slate.ts";

const base = `${process.env.SITE}/api/jobs`;
const headers = { Authorization: `Bearer ${process.env.CRON_SECRET}` };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const inWindow = () => { const s = Math.floor(Date.now() / 1000) % 1800; return s >= 20 && s < 420; };
const ms = (x) => (x == null ? null : Date.parse(x));
const num = (x) => (x == null ? null : Number(x));

async function table(name, take) {
  let after = null, rows = 0, pages = 0, fails = 0;
  for (;;) {
    while (!inWindow()) await sleep(5000);
    const url = `${base}?backup=page&table=${name}&limit=5000${after ? `&after=${encodeURIComponent(JSON.stringify(after))}` : ""}`;
    const res = await fetch(url, { headers, signal: AbortSignal.timeout(110_000) }).catch(() => null);
    if (!res || res.status !== 200) {
      if (++fails > 4) throw new Error(`${name}: the export answered ${res?.status ?? "nothing"} on page ${pages}`);
      await sleep(15_000);
      continue;
    }
    const page = await res.json();
    for (const line of page.lines) { rows += 1; take(JSON.parse(line)); }
    pages += 1;
    if (page.done) break;
    after = page.next;
    await sleep(300);
  }
  console.log(`${name}: ${rows} rows, ${pages} pages, ${new Date().toISOString()}`);
}

/** The instant an Eastern day begins (winter and summer time both handled). */
const dayStart = (day) => [4, 5].map((h) => Date.parse(`${day}T0${h}:00:00Z`)).find((t) => easternDay(t) === day && easternDay(t - 1) !== day);

const games = new Map(); // event -> { league, day, pair, sides: Map(code -> { settled, marks, ticks }) }
const sideOf = (id) => {
  const g = parseKalshiGame(id);
  if (!g) return null;
  const event = id.slice(0, id.lastIndexOf("-"));
  if (!games.has(event)) games.set(event, { league: g.league, day: g.day, pair: g.pair, sides: new Map() });
  const sides = games.get(event).sides;
  if (!sides.has(g.code)) sides.set(g.code, { settled: null, checkedAt: null, marks: [], ticks: [] });
  return sides.get(g.code);
};
await table("bet_results", (r) => {
  if (r.venue !== "kalshi") return;
  const s = sideOf(r.id);
  if (s) { s.settled = r.yes === true || r.yes === false; s.checkedAt = ms(r.checked_at); }
});
await table("bet_marks", (r) => {
  if (r.venue !== "kalshi") return;
  const s = sideOf(r.id);
  if (s) s.marks.push({ day: r.day, markedAt: ms(r.marked_at), closesAt: ms(r.closes_at), category: r.category ?? "", bid: num(r.bid), ask: num(r.ask) });
});
await table("bet_ticks", (r) => {
  if (r.venue !== "kalshi") return;
  const s = sideOf(r.id);
  if (s) s.ticks.push({ at: ms(r.at), bid: num(r.bid), ask: num(r.ask), bidSize: null, askSize: null });
});

const usable = (q) => q.bid > 0 && q.ask < 1 && q.ask >= q.bid && q.ask - q.bid <= 0.1 + 1e-9;
const mid = (xs) => { const v = [...xs].sort((a, b) => a - b); return v.length ? v[Math.floor(v.length / 2)] : null; };
const leagues = new Map();
for (const g of games.values()) leagues.set(g.league, [...(leagues.get(g.league) ?? []), g]);
const today = easternDay(Date.now());
const out = [];
for (const [league, list] of leagues) {
  const past = list.filter((g) => g.day < today);
  const done = past.filter((g) => g.sides.size >= 2 && [...g.sides.values()].every((s) => s.settled === true));
  if (done.length < 20) continue;
  const teams = new Map(), weeks = new Map();
  const n = { homeKnown: 0, tieSide: 0, anyMark: 0, beforeDay: 0, before10: 0, tickBefore10: 0, clean: 0, cleanPriced: 0 };
  const lead = [], wait = [];
  for (const g of done) {
    const codes = [...g.sides.keys()].filter((c) => c !== "TIE"), sides = [...g.sides.values()], start = dayStart(g.day);
    for (const c of codes) teams.set(c, (teams.get(c) ?? 0) + 1);
    const w = new Date(Date.parse(`${g.day}T00:00:00Z`) - ((new Date(`${g.day}T00:00:00Z`).getUTCDay() + 6) % 7) * 86400_000).toISOString().slice(0, 10);
    weeks.set(w, (weeks.get(w) ?? 0) + 1);
    if (g.sides.has("TIE")) n.tieSide += 1;
    if (codes.length === 2 && (g.pair === codes[0] + codes[1] || g.pair === codes[1] + codes[0])) n.homeKnown += 1;
    const has = (list, until) => sides.some((s) => list(s).some((q) => q.at != null && q.at < until && usable(q)));
    const marks = (s) => s.marks.map((m) => ({ at: m.markedAt, bid: m.bid, ask: m.ask }));
    if (sides.some((s) => s.marks.length)) n.anyMark += 1;
    const b0 = has(marks, start), b10 = has(marks, start + 10 * 3600_000), t10 = has((s) => s.ticks, start + 10 * 3600_000);
    if (b0) n.beforeDay += 1;
    if (b10) { n.before10 += 1; lead.push(Math.min(...sides.flatMap((s) => marks(s).filter((q) => q.at < start + 10 * 3600_000 && usable(q)).map((q) => (start - q.at) / 3600_000)))); }
    if (t10) n.tickBefore10 += 1;
    wait.push((Math.max(...sides.map((s) => s.checkedAt ?? 0)) - start) / 3600_000);
    const fenced = sides.some((s) => s.marks.length && fencesOf(s.marks, s.ticks, s.marks.at(-1).closesAt, false).length);
    if (!fenced) { n.clean += 1; if (b10 || t10) n.cleanPriced += 1; }
  }
  const days = [...new Set(done.map((g) => g.day))].sort();
  const per = [...teams.values()].sort((a, b) => a - b);
  out.push({ league, seen: past.length, settled: done.length, notAllSettled: past.length - done.length, firstDay: days[0], lastDay: days.at(-1), days: days.length, teams: teams.size, gamesPerTeam: { fewest: per[0], median: mid(per), most: per.at(-1) }, byWeek: Object.fromEntries([...weeks].sort()), ...n, hoursFromLastPriceToGameDay: mid(lead), hoursFromGameDayToResult: mid(wait) });
}
out.sort((a, b) => b.settled - a.settled);
console.log(JSON.stringify({ at: new Date().toISOString(), note: "counts only; which way a game ended was dropped as it was read", leagues: out }, null, 1));
