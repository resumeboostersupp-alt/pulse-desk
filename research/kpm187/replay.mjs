// kpm187: Kalshi's letters for the clubs, and stored copies of listings through the hockey reader as it was and as it is now.
//   node research/kpm187/replay.mjs <copy.json> ...        OLD=<path to an older state.ts> compares with that file as well;
//   WEEK=<json: [[day, away, home], ...]> and TICKERS=<text with tickers in it> check home and away against a stored week of the league's own schedule.
// No request, no price and no result is read. A copy names no home side: here it is the second name, and WEEK checks that.
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { askOf, gameOf } from "../../src/lib/algo29/state.ts";
import { teamsFor, TEAMS } from "../../src/lib/bet-media/teams.ts";
import { askNba } from "../../src/lib/card7/bets.ts";
import { ALL, nhlCodes, pairsOf, SHORT, tallyOf, waysOf } from "../../src/lib/kpm187/clubs.ts";
import { kalshiCodes } from "../../src/lib/nfl-data.ts";

const seen = new Map();
const walk = (o) => { if (Array.isArray(o)) return o.forEach(walk); if (!o || typeof o !== "object") return; if (typeof o.id === "string" && typeof o.outcome === "string" && typeof o.event === "string" && /^KX(NBA|NHL|NFL|MLB)[A-Z0-9]*-\d\d[A-Z]{3}\d\d/.test(o.id)) seen.set(o.id, { venue: "kalshi", id: o.id, eventId: "", event: o.event, outcome: o.outcome, url: "" }); Object.values(o).forEach(walk); };
for (const f of process.argv.slice(2)) walk(JSON.parse(readFileSync(f, "utf8")));
const rows = [...seen.values()], of = (l) => rows.filter((r) => r.id.startsWith(`KX${l}`)), main = (r) => /^KX(NHL|NBA|NFL|MLB)(GAME|SPREAD|TOTAL)-/.test(r.id);
const MON = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"];

// 1. The letters of every club in every league: the ending of a winner or spread bet beside the name in the same bet.
for (const l of ["NHL", "NBA", "NFL", "MLB"]) {
  const codes = new Map();
  for (const r of of(l)) { const m = /^KX[A-Z]{3}(?:GAME|SPREAD)-[A-Z0-9]+-([A-Z]+)\d*$/.exec(r.id), t = m && teamsFor(r.outcome.replace(/ wins? by .*/, "")).filter((x) => x.league === l); if (m && t.length === 1) codes.set(m[1], new Set([...(codes.get(m[1]) ?? []), t[0].abbr])); }
  const all = TEAMS.filter((t) => t.league === l).map((t) => t.abbr), got = new Set([...codes.values()].flatMap((s) => [...s]));
  console.log(l, `${of(l).length} bets;`, `${got.size} of ${all.length} clubs seen by letters and name;`, "written otherwise:", JSON.stringify([...codes].filter(([c, s]) => s.size !== 1 || !s.has(c)).map(([c, s]) => `${[...s]} as ${c}`)), "not seen:", JSON.stringify(all.filter((c) => !got.has(c))));
}
// 2. Every ordered pair of clubs, Kalshi's letters alone and every mix of the two ways.
for (const [name, codes] of [["Kalshi's letters", (c) => [SHORT[c] ?? c]], ["every mix", nhlCodes]]) { const m = pairsOf(ALL, codes); console.log(`${name}: ${ALL.length * (ALL.length - 1)} pairs, ${m.size} rows of letters, ${[...m.values()].filter((x) => x.length > 1).length} with two readings`); }
// 3. The hockey reader, before and now.
const place = (t) => ({ abbrev: t.abbr, place: t.city.replace(/^(New York) [IR]$/, "$1"), common: t.nick }), nhl = new Map();
for (const r of of("NHL")) {
  const m = /^KXNHL[A-Z0-9]*-(\d\d)([A-Z]{3})(\d\d)([A-Z]+)/.exec(r.id), names = /^(.+?) (?:vs\.?|at) (.+?)(?::| \(|$)/.exec(r.event), t = names && [names[1], names[2]].map((n) => TEAMS.filter((x) => x.league === "NHL" && [x.city.replace(/^(New York) [IR]$/, `$1 ${x.nick}`), `${x.city} ${x.nick}`, x.city].includes(n)));
  if (m && t?.every((x) => x.length === 1)) { const day = `20${m[1]}-${String(MON.indexOf(m[2]) + 1).padStart(2, "0")}-${m[3]}`, [a, h] = t.map((x) => x[0]); nhl.set(`${day}${a.abbr}${h.abbr}`, { league: "NHL", day, home: h.abbr, away: a.abbr, startsAt: null, homeNames: place(h), awayNames: place(a) }); }
}
const games = [...nhl.values()], old = process.env.OLD ? await import(pathToFileURL(process.env.OLD).href) : null, say = (x) => JSON.stringify(x), two = (r) => { const m = /^KXNHL[A-Z0-9]*-\d\d[A-Z]{3}\d\d([A-Z]+)/.exec(r.id); return waysOf(m?.[1] ?? "").some((w) => w.short); };
const n = { games: games.length, "winners, spreads, totals": 0, "read before": 0, "read now": 0, "read before and different now": 0, "differs from the old file": 0, "on the four clubs": 0, "of them read before": 0, "of them read now": 0, "any hockey bet whose game is found before": 0, "and now": 0 };
for (const r of of("NHL")) {
  const was = askOf(r, games), now = askOf(r, games, true), g0 = gameOf(r, games), g1 = gameOf(r, games, true);
  if (old && (say(old.askOf(r, games)) !== say(was) || say(old.gameOf(r, games)) !== say(g0))) n["differs from the old file"]++;
  if ((was && say(was) !== say(now)) || (g0 && g0 !== g1)) n["read before and different now"]++;
  n["any hockey bet whose game is found before"] += g0 ? 1 : 0; n["and now"] += g1 ? 1 : 0;
  if (!main(r)) continue;
  n["winners, spreads, totals"]++; n["read before"] += was ? 1 : 0; n["read now"] += now ? 1 : 0;
  if (two(r)) { n["on the four clubs"]++; n["of them read before"] += was ? 1 : 0; n["of them read now"] += now ? 1 : 0; }
}
console.table(n);
console.log("what the status route would say:", say(tallyOf(of("NHL"), games, (b) => askOf({ ...b, eventId: "", url: "" }, games, true)?.g ?? null)));
const lost = of("NHL").filter((r) => main(r) && !askOf(r, games, true)); console.log("hockey winners, spreads and totals not read now:", say(lost.map((r) => `${r.id} ${r.outcome}`)));
// 4. Home and away against the league's own stored week, by the letters alone.
if (process.env.WEEK) {
  const week = JSON.parse(readFileSync(process.env.WEEK, "utf8")), days = new Set(week.map((w) => w[0])), mine = new Map();
  for (const m of readFileSync(process.env.TICKERS, "utf8").matchAll(/KXNHL[A-Z0-9]*-(\d\d)([A-Z]{3})(\d\d)([A-Z]{4,6})\b/g)) { const day = `20${m[1]}-${String(MON.indexOf(m[2]) + 1).padStart(2, "0")}-${m[3]}`; if (days.has(day)) mine.set(day + m[4], { day, ways: waysOf(m[4]) }); }
  const all = [...mine.values()], ok = all.filter((g) => g.ways.length === 1 && week.some((w) => w[0] === g.day && w[1] === g.ways[0].away && w[2] === g.ways[0].home));
  console.log(`stored schedule: ${ok.length} of ${all.length} games with the same home and away; with one of the four clubs: ${ok.filter((g) => g.ways[0].short).map((g) => `${g.ways[0].away} at ${g.ways[0].home}`).join(", ")}`);
}
// 5. The other leagues: counted only.
for (const [l, codes] of [["NBA", (c) => [c]], ["NFL", kalshiCodes]]) {
  const clubs = TEAMS.filter((t) => t.league === l).map((t) => (t.abbr === "LAR" ? "LA" : t.abbr)), ways = pairsOf(clubs, codes), list = new Map();
  for (const r of of(l)) { const m = /^KX[A-Z]{3}[A-Z0-9]*-(\d\d)([A-Z]{3})(\d\d)([A-Z]+)/.exec(r.id), w = ways.get(m?.[4] ?? ""); if (w?.length === 1) { const day = `20${m[1]}-${String(MON.indexOf(m[2]) + 1).padStart(2, "0")}-${m[3]}`; list.set(day + w[0].away + w[0].home, { id: day + w[0].home, league: l, day, start: 0, home: w[0].home, away: w[0].away, startsAt: null }); } }
  const games = [...list.values()], bets = of(l).filter(main), miss = bets.filter((r) => !(l === "NBA" ? askNba(r, games) : askOf(r, games)));
  console.log(l, `${[...ways.values()].filter((x) => x.length > 1).length} rows of letters with two readings; ${bets.length - miss.length} of ${bets.length} winners, spreads and totals read on ${games.length} games; not read:`, say(miss.map((r) => `${r.id} ${r.outcome}`)));
}
