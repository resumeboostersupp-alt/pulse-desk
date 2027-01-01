// kpm185: stored copies through the running readers as they were and as they are now. node research/kpm185/replay.mjs <copy.json> ...
// No request, no result read. The copies lack a bet's address and its second side: the address is rebuilt from the game's day, the
// second side taken from the title (the live job uses the stored ones). Shown: every row that was read before comes out the same.
import { readFileSync } from "node:fs";
import { askOf } from "../../src/lib/algo29/state.ts";
import { kalshiCodes } from "../../src/lib/nfl-data.ts";
import { TEAMS } from "../../src/lib/bet-media/teams.ts";
import { askNba } from "../../src/lib/card7/bets.ts";
import { splitEvent } from "../../src/lib/kpm184/read.ts";
import { betKey, nameAll, questionOf } from "../../src/lib/kpm185/spreads.ts";

const seen = new Map();
for (const f of process.argv.slice(2)) { const d = JSON.parse(readFileSync(f, "utf8")); for (const r of Array.isArray(d) ? d : d.rows) { const k = `${r.venue}|${r.id}`, had = seen.get(k); if (!had || Date.parse(r.seen) >= Date.parse(had.seen)) seen.set(k, r); } }
const SITE = { "nba.com": "NBA", "nhl.com": "NHL", "nfl.com": "NFL" }, MON = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"];
const team = (l, name) => { const n = name.trim().toLowerCase(), hit = TEAMS.filter((t) => t.league === l && (n === t.nick.toLowerCase() || n.endsWith(` ${t.nick.toLowerCase()}`))); return hit.length === 1 ? hit[0] : null; };
const sides = (title) => /^(.+?) vs\.? (.+)$/.exec(title), games = new Map(), rows = [];
for (const r of seen.values()) {
  const m = /^KX(NBA|NHL|NFL)(?:GAME|SPREAD|TOTAL)-(\d\d)([A-Z]{3})(\d\d)(?:\d{4})?([A-Z]+)-/.exec(r.id);
  if (r.venue !== "kalshi" || !m) continue;
  const day = `20${m[2]}-${String(MON.indexOf(m[3]) + 1).padStart(2, "0")}-${m[4]}`, of = TEAMS.filter((t) => t.league === m[1]), code = (t) => [...(t.league === "NFL" ? kalshiCodes(t.abbr) : [t.abbr]), ...(t.league === "NHL" ? [t.abbr.slice(0, 2)] : [])];
  for (const a of of) for (const h of of) if (a !== h && code(a).some((x) => code(h).some((y) => m[5] === x + y))) games.set(`${m[1]}|${[a.abbr, h.abbr].sort()}`, { l: m[1], day, home: h, away: a });
  rows.push({ venue: "kalshi", id: r.id, eventId: "", event: r.event, outcome: r.outcome, other: null, url: "", rule: r.rule, l: m[1] });
}
for (const r of seen.values()) {
  const l = SITE[r.settles], title = splitEvent(r.event).title, s = sides(title), one = s && l && team(l, s[1]), two = s && l && team(l, s[2]);
  if (r.venue !== "polymarket" || !one || !two) continue;
  const key = `${l}|${[one.abbr, two.abbr].sort()}`;
  if (!games.has(key)) games.set(key, { l, day: new Date(Date.parse(r.closes) - 5 * 3_600_000).toISOString().slice(0, 10), home: two, away: one });
  const g = games.get(key), ou = /^(over|under)$/i.test(r.outcome);
  rows.push({ venue: "polymarket", id: r.id, eventId: "", event: r.event, outcome: r.outcome, other: ou ? (/over/i.test(r.outcome) ? "Under" : "Over") : r.outcome === s[1] ? s[2] : s[1], url: `https://polymarket.com/event/${l.toLowerCase()}-${g.away.abbr.toLowerCase()}-${g.home.abbr.toLowerCase()}-${g.day}`, rule: r.rule, l });
}
const side = (t) => ({ abbrev: t.abbr, place: t.league === "NHL" ? t.city.replace(/^(New York) [IR]$/, "$1") : t.city, common: t.nick }), all = [...games.values()], nba = all.filter((g) => g.l === "NBA").map((g, i) => ({ id: String(i), day: g.day, start: 0, home: g.home.abbr, away: g.away.abbr }));
const other = all.filter((g) => g.l !== "NBA").map((g) => ({ league: g.l, day: g.day, home: g.home.abbr, away: g.away.abbr, startsAt: null, ...(g.l === "NHL" ? { homeNames: side(g.home), awayNames: side(g.away) } : {}) }));
const read = (b) => { const a = b.l === "NBA" ? askNba(b, nba) : askOf(b, other); return a && { game: `${b.l}|${a.g.day}|${a.g.away}|${a.g.home}`, ...a.ask }; };
const { events, tally } = nameAll(rows, new Map(rows.map((r) => [betKey(r), { rule: r.rule }])), new Set(["NBA", "NHL", "NFL"]));
const out = {}, add = (l, k, n = 1) => { const o = (out[l] ??= { "Kalshi rows": 0, "read before": 0, "read now": 0, "Kalshi rows that differ": 0, "other rows that differ": 0, "Polymarket rows read before": 0, "spreads now read": 0, "on a line Kalshi has too": 0, "games before": 0, "games now": 0 }); o[k] += n; };
const was = { NBA: new Set(), NHL: new Set(), NFL: new Set() }, now = { NBA: new Set(), NHL: new Set(), NFL: new Set() }, onKalshi = new Set(), fresh = [];
for (const b of rows) {
  const old = read(b), text = events.get(betKey(b)), cur = read(text ? { ...b, event: text } : b), K = b.venue === "kalshi";
  if (K) add(b.l, "Kalshi rows");
  if (old) { was[b.l].add(old.game); add(b.l, K ? "read before" : "Polymarket rows read before"); }
  if (cur) { now[b.l].add(cur.game); if (K) { add(b.l, "read now"); onKalshi.add(`${cur.game}|${questionOf(cur).key}`); } }
  if (!old && cur && !K) { add(b.l, "spreads now read"); fresh.push({ l: b.l, key: `${cur.game}|${questionOf(cur).key}` }); }
  else if (JSON.stringify(old) !== JSON.stringify(cur)) add(b.l, K ? "Kalshi rows that differ" : "other rows that differ");
}
for (const f of fresh) if (onKalshi.has(f.key)) add(f.l, "on a line Kalshi has too");
for (const l of Object.keys(out)) { out[l]["games before"] = was[l].size; out[l]["games now"] = now[l].size; }
console.table(out); console.log(JSON.stringify(tally));
const lost = rows.filter((b) => b.venue === "kalshi" && !read(b)), why = {};
for (const b of lost) { if (process.env.SHOW) console.log(b.id, "|", b.outcome); const k = `${b.l} ${/^KX[A-Z]+/.exec(b.id)[0].slice(5)} ${/-(?:[^-]*?)((?:LA|NJ|SJ|TB)[A-Z]*|[A-Z]{2,3}(?:LA|NJ|SJ|TB))-/.test(b.id) && b.l === "NHL" ? "a club Kalshi writes with two letters" : "other"}`; why[k] = (why[k] ?? 0) + 1; }
for (const b of rows) if (events.has(betKey(b)) && !read({ ...b, event: events.get(betKey(b)) })) console.log("named, but no game found:", b.l, "|", b.event, "|", b.url);
console.log("Kalshi rows not read, before and now alike:", JSON.stringify(why));
