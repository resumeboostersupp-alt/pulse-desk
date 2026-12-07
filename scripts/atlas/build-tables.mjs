// Builds the frozen tables anchors.mjs reads, from non-result fields only:
//   kalshi-series.json  series -> first title, category, New York close clock and day offset,
//                       clockAny (most common close clock over all its markets), hourly flag.
//                       The clocks are used ONLY for the scheduled categories (F2), never for text anchors.
//   team-aliases.json   per league: Kalshi team codes and the Kalshi <-> Polymarket code map
//   kickoffs.json       (league, New York date, Polymarket team pair) -> kickoff from Polymarket (F3 rule)
// Kalshi columns read: ticker, event_ticker, title, yes_sub_title, open_time, close_time. Polymarket columns read: slug,
// question, outcomes, end_date. Never result, status, outcome_prices or closed.
// Deterministic: files are read in sorted order and every tie is broken by a fixed rule.
//
// Usage: node scripts/atlas/build-tables.mjs [sampleOut.json]
//   sampleOut (optional): also write a seeded random sample of Kalshi markets per series for the eye checks.
import { readdirSync, writeFileSync } from "node:fs";
import { KALSHI, POLY, readColumns, ms, nyDate, nyMinuteOfDay, dayDiff, rng } from "./archive-io.mjs";
import { classifyKalshiSeries } from "./kalshi-classify.mjs";
import { classify } from "./polymarket-classify.mjs";
import { parseTickerDate, polyKickoff, parsePolyGameSlug, KALSHI_GAME_LEAGUE, POLY_LEAGUE_OF } from "./anchors.mjs";

const OUT = new URL("./", import.meta.url);
const sampleOut = process.argv[2] ?? null;
const t0 = Date.now(); const log = (...a) => console.error(`[${((Date.now() - t0) / 1000).toFixed(0)}s]`, ...a);
const modeOf = (map) => { let best = null, bn = -1; for (const [k, v] of [...map].sort((a, b) => (a[0] < b[0] ? -1 : 1))) if (v > bn) { bn = v; best = k; } return [best, bn]; };

// ---------------- Kalshi ----------------
const series = new Map(); // s -> { title0, n, clockAll: Map, offClock: Map, hours: Set }
const gameEvents = new Map(); // event_ticker -> { league, date, letters, suffixes:Set }
const kNames = {}; // league -> Map(code -> team name from yes_sub_title, first seen)
const R = rng(20261202); const RES = 200; const reservoir = new Map();
const mFiles = readdirSync(KALSHI + "markets/").filter((f) => f.endsWith(".parquet")).sort();
let nMk = 0;
for (const f of mFiles) {
  for (const m of await readColumns(KALSHI + "markets/" + f, ["ticker", "event_ticker", "title", "yes_sub_title", "open_time", "close_time"])) {
    nMk++;
    const ev = m.event_ticker ?? ""; const s = ev.split("-")[0];
    let S = series.get(s);
    if (!S) { S = { title0: m.title ?? "", n: 0, clockAll: new Map(), offClock: new Map(), hours: new Set() }; series.set(s, S); }
    S.n++;
    const c = ms(m.close_time);
    if (Number.isFinite(c)) {
      const k = nyMinuteOfDay(c); S.clockAll.set(k, (S.clockAll.get(k) ?? 0) + 1);
      const td = parseTickerDate(ev);
      if (td) {
        if (td.hour != null) S.hours.add(td.hour);
        else { const key = dayDiff(td.date, nyDate(c)) * 1440 + k; S.offClock.set(key, (S.offClock.get(key) ?? 0) + 1); }
      }
    }
    const gl = s.match(/^KX(NFL|NCAAF|NBA|NHL|MLB|NCAAMB|WNBA)GAME$/);
    if (gl) {
      const td = parseTickerDate(ev);
      if (td && td.precision === "day") {
        let g = gameEvents.get(ev); if (!g) { g = { league: KALSHI_GAME_LEAGUE[gl[1]], date: td.date, letters: (td.rest.match(/^[A-Z]+/) || [""])[0], suffixes: new Set() }; gameEvents.set(ev, g); }
        const suf = String(m.ticker).slice(ev.length + 1); if (/^[A-Z]+$/.test(suf)) { g.suffixes.add(suf); const nm = (kNames[g.league] ??= new Map()); if (!nm.has(suf) && m.yes_sub_title) nm.set(suf, String(m.yes_sub_title)); }
      }
    }
    if (sampleOut && !s.startsWith("KXMVE")) {
      let r = reservoir.get(s); if (!r) { r = { seen: 0, rows: [] }; reservoir.set(s, r); }
      r.seen++;
      const row = { ticker: m.ticker, event_ticker: ev, title: m.title, open_time: ms(m.open_time), close_time: c };
      if (r.rows.length < RES) r.rows.push(row); else { const j = Math.floor(R() * r.seen); if (j < RES) r.rows[j] = row; }
    }
  }
}
log("kalshi markets", nMk, "series", series.size, "game events", gameEvents.size);

const seriesOut = {};
for (const s of [...series.keys()].sort()) {
  const S = series.get(s); const c = classifyKalshiSeries(s, S.title0);
  let clock = null, offset = 0;
  if (S.offClock.size) { const [k] = modeOf(S.offClock); offset = Math.floor(k / 1440); clock = ((k % 1440) + 1440) % 1440; }
  else if (S.clockAll.size) { clock = modeOf(S.clockAll)[0]; offset = 0; }
  const clockAny = S.clockAll.size ? modeOf(S.clockAll)[0] : null;
  seriesOut[s] = { title0: S.title0, cat: c.cat, league: c.league ?? null, bet: c.bet ?? null, clock, offset, clockAny, hourly: S.hours.size >= 3, n: S.n };
}
writeFileSync(new URL("kalshi-series.json", OUT), JSON.stringify(seriesOut));
log("wrote kalshi-series.json");

// Kalshi team codes per league: game-winner market suffixes.
const kCodes = {};
for (const g of gameEvents.values()) for (const x of g.suffixes) (kCodes[g.league] ??= new Set()).add(x);
// Split each game event's letters with its own two suffixes (exact), else with the league code set (unique).
const kGames = []; let kUnsplit = 0;
for (const [ev, g] of [...gameEvents].sort((a, b) => (a[0] < b[0] ? -1 : 1))) {
  let pair = null;
  const sx = [...g.suffixes].sort();
  for (const a of sx) for (const b of sx) if (a !== b && a + b === g.letters) pair = [a, b];
  if (!pair) { const set = kCodes[g.league]; const out = []; for (let i = 2; i <= g.letters.length - 2; i++) { const a = g.letters.slice(0, i), b = g.letters.slice(i); if (set.has(a) && set.has(b)) out.push([a, b]); } if (out.length === 1) pair = out[0]; }
  if (!pair) { kUnsplit++; continue; }
  kGames.push({ ev, league: g.league, date: g.date, pair });
}
log("kalshi games split", kGames.length, "unsplit", kUnsplit);

// ---------------- Polymarket ----------------
const POLY_LEAGUES = new Map(Object.entries(POLY_LEAGUE_OF).map(([k, v]) => [v, k]));
const pk = new Map(); // key -> Map(kickoff -> count)
const pq = new Map(); // key -> moneyline question text (team names), for the alias name check
const pFiles = readdirSync(POLY + "markets/").filter((f) => f.endsWith(".parquet")).sort();
let nPm = 0, nGameRows = 0, nNoKick = 0;
for (const f of pFiles) {
  for (const r of await readColumns(POLY + "markets/" + f, ["slug", "question", "outcomes", "end_date"])) {
    nPm++;
    const g = parsePolyGameSlug(r.slug); if (!g || !POLY_LEAGUES.has(g.league)) continue;
    let outs = []; try { outs = JSON.parse(r.outcomes || "[]"); } catch { /* ignored */ }
    const [cat] = classify(r.question, r.slug, outs);
    if (!cat.startsWith("sports")) continue;
    nGameRows++;
    const k = polyKickoff(r.slug, ms(r.end_date)); if (k.kickoff == null) { nNoKick++; continue; }
    const key = `${POLY_LEAGUES.get(g.league)}|${g.date}|${[g.a, g.b].sort().join("|")}`;
    let mm = pk.get(key); if (!mm) { mm = new Map(); pk.set(key, mm); } mm.set(k.kickoff, (mm.get(k.kickoff) ?? 0) + 1);
    if (!g.suffix || g.suffix === "moneyline") { const qs = (pq.get(key) ?? ""); if (qs.length < 400) pq.set(key, qs + " " + String(r.question ?? "")); }
  }
}
const kickoffs = {}; let ambiguous = 0;
for (const key of [...pk.keys()].sort()) {
  const mm = pk.get(key); let tot = 0; for (const v of mm.values()) tot += v;
  const [best, bn] = modeOf(mm);
  if (mm.size === 1 || bn / tot >= 2 / 3) kickoffs[key] = best; else { kickoffs[key] = null; ambiguous++; }
}
writeFileSync(new URL("kickoffs.json", OUT), JSON.stringify(kickoffs));
log("polymarket markets", nPm, "US-league game rows", nGameRows, "no kickoff", nNoKick, "kickoff keys", pk.size, "ambiguous", ambiguous);

// ---------------- team aliases ----------------
// Direct: a Kalshi code equals a Polymarket code in lower case on a game both list (same league,
// New York date, both teams). Learned: on a date where a Kalshi game and exactly one Polymarket game
// share one team through a DIRECT code, the other two codes are a vote, counted only when the Kalshi
// team name (game market yes_sub_title) shares a word of 4+ letters with that Polymarket game's
// question (college leagues only; in the pro leagues, with ~30 teams, the name check is skipped and
// 3 votes are needed). A learned alias needs >= 2 such votes (3 in pro leagues) and no vote for any other code. Several Kalshi
// codes may map to one Polymarket code (Kalshi renamed some codes mid-season, e.g. TB/TBL); one Kalshi
// code never maps to two. Codes, names and dates only.
const polyByDay = new Map();
for (const key of Object.keys(kickoffs)) { const [lg, d, a, b] = key.split("|"); const k2 = lg + "|" + d; if (!polyByDay.has(k2)) polyByDay.set(k2, []); polyByDay.get(k2).push([a, b, key]); }
const PRO = new Set(["NFL", "NBA", "NHL", "MLB", "WNBA"]); // ~30 teams each: votes need no name check, but 3 of them
const STOP = new Set(["state", "university", "college", "saint", "north", "south", "east", "west", "central", "eastern", "western", "northern", "southern", "city", "team"]);
const words = (x) => String(x ?? "").toLowerCase().normalize("NFD").replace(/[^a-z ]/g, " ").split(/\s+/).filter((w) => w.length >= 4 && !STOP.has(w));
const nameOk = (lg, code, key) => { const nm = kNames[lg]?.get(code); const q = pq.get(key) ?? ""; if (!nm || !q) return false; const qw = new Set(words(q)); return words(nm).some((w) => qw.has(w)); };
const direct = {}, votes = {};
for (const lg of Object.keys(kCodes)) { direct[lg] = new Map(); votes[lg] = new Map(); }
for (const g of kGames) {
  const pl = polyByDay.get(g.league + "|" + g.date) ?? [];
  const [x, y] = g.pair.map((c) => c.toLowerCase());
  for (const [a, b] of pl) if ((a === x && b === y) || (a === y && b === x)) { direct[g.league].set(g.pair[0], x); direct[g.league].set(g.pair[1], y); }
}
let learnedCount = 0;
for (let round = 0; round < 3; round++) {
  for (const lg of Object.keys(votes)) votes[lg].clear();
  for (const g of kGames) {
    const pl = polyByDay.get(g.league + "|" + g.date) ?? [];
    for (let side = 0; side < 2; side++) {
      const known = direct[g.league].get(g.pair[side]), other = g.pair[1 - side];
      if (!known || direct[g.league].has(other)) continue;
      const cands = pl.filter(([a, b]) => a === known || b === known);
      if (cands.length !== 1) continue;
      const [a, b, key] = cands[0]; const o = a === known ? b : a;
      const pro = PRO.has(g.league);
      if (!pro && !nameOk(g.league, other, key)) continue;
      const vm = votes[g.league]; if (!vm.has(other)) vm.set(other, new Map()); const v = vm.get(other); v.set(o, (v.get(o) ?? 0) + 1);
    }
  }
  for (const lg of Object.keys(votes)) for (const [kc, v] of [...votes[lg]].sort((p, q) => (p[0] < q[0] ? -1 : 1))) {
    if (v.size !== 1) continue; const [[best, bn]] = [...v];
    if (bn >= (PRO.has(lg) ? 3 : 2)) { direct[lg].set(kc, best); learnedCount++; }
  }
}
log("learned aliases", learnedCount);
const leagues = {};
for (const lg of Object.keys(kCodes).sort()) {
  const k2p = Object.fromEntries([...direct[lg]].sort((a, b) => (a[0] < b[0] ? -1 : 1)));
  const p2k = {}; for (const [k, p] of Object.entries(k2p)) (p2k[p] ??= []).push(k);
  leagues[lg] = { kalshiCodes: [...kCodes[lg]].sort(), kalshiNames: Object.fromEntries([...(kNames[lg] ?? new Map())].sort((a, b) => (a[0] < b[0] ? -1 : 1))), kalshiToPoly: k2p, polyToKalshi: Object.fromEntries(Object.entries(p2k).sort()), unmappedKalshiCodes: [...kCodes[lg]].filter((c) => !k2p[c]).sort() };
}
writeFileSync(new URL("team-aliases.json", OUT), JSON.stringify({ rule: "Kalshi game-winner suffix codes. Direct: lower-case equal codes on a game both exchanges list on the same New York date. Learned: no rival code and >=2 votes (college: each vote from a game sharing one direct code whose Polymarket question shares a 4+ letter word with the Kalshi team name) or >=3 votes (NFL, NBA, NHL, MLB, WNBA: no name check). Built from tickers, team names, slugs, questions and dates only.", leagues }, null, 1));
for (const lg of Object.keys(leagues)) log(lg, "codes", leagues[lg].kalshiCodes.length, "mapped", Object.keys(leagues[lg].kalshiToPoly).length, "unmapped", leagues[lg].unmappedKalshiCodes.length);

if (sampleOut) {
  const out = {}; for (const [s, r] of reservoir) out[s] = { seen: r.seen, rows: r.rows };
  writeFileSync(sampleOut, JSON.stringify(out));
  log("wrote sample", sampleOut);
}
log("done");
