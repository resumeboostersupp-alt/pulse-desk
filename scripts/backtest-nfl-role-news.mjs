// Register entry 2026-12-07-nfl-role-news-history: after a headline says a back, receiver or tight end's role will
// grow (or shrink), does his next-game snap share move that way by more than similar players' does? Also scores the
// frozen role-v1 claim rules on the hand-labelled headline set (research/nfl-role-news-labels.json, held-out part).
// Writes src/lib/nfl-role-news-results.ts.
//
//   NFL_ROLE_CACHE=~/.config/pulse-desk/cache/nfl-role node scripts/backtest-nfl-role-news.mjs
//
// Inputs, all in NFL_ROLE_CACHE (no network request here):
//   archive.json             CBS Sports fantasy football headlines read 2026-12-07/08 (the news sitemap with publish
//                            times, and each item page's "More News" list: an absolute date for items more than 30 days
//                            old, "N days/hours ago" for newer ones). Headline, link, date and, where the item page was
//                            read, the speaker role-v1 found in its first paragraph (the paragraph itself is not kept).
//   snap_counts_2026.csv.gz, stats_player_week_2026.csv.gz   nflverse release files (github.com/nflverse/nflverse-data)
//   games.csv                nflverse schedule (raw.githubusercontent.com/nflverse/nfldata), kickoff day and time (ET)
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";
import { homedir } from "node:os";

const at = (p) => new URL(p, import.meta.url).href;
const R = await import(at("../src/lib/nfl-role-news.ts"));
const { HISTORY_ID, ROLE_VERSION, classifyRole, splitHeadline, speakerOf, nameKey, isCoach, baselineOf, signed, clusteredT, binomialP, mulberry32, passes } = R;

const CACHE = (process.env.NFL_ROLE_CACHE ?? `${homedir()}/.config/pulse-desk/cache/nfl-role`).replace(/^~/, homedir());
const LABELS = fileURLToPath(new URL("../research/nfl-role-news-labels.json", import.meta.url));
const OUT = fileURLToPath(new URL("../src/lib/nfl-role-news-results.ts", import.meta.url));
const SKILL = new Set(["RB", "WR", "TE", "FB"]);

// ------------------------------------------------------------------ csv
function parseCsv(text) {
  const rows = [];
  let row = [];
  let cell = "";
  let q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; } else if (c === '"') q = false; else cell += c;
    } else if (c === '"') q = true;
    else if (c === ",") { row.push(cell); cell = ""; }
    else if (c === "\n") { row.push(cell); rows.push(row); row = []; cell = ""; }
    else if (c !== "\r") cell += c;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  const head = rows.shift() ?? [];
  return rows.filter((r) => r.length === head.length).map((r) => Object.fromEntries(head.map((h, i) => [h, r[i]])));
}
const csv = (name) => parseCsv(name.endsWith(".gz") ? gunzipSync(readFileSync(`${CACHE}/${name}`)).toString("utf8") : readFileSync(`${CACHE}/${name}`, "utf8"));
const TEAM_FIX = { LAR: "LA", WSH: "WAS", JAC: "JAX", LVR: "LV", ARZ: "ARI", OAK: "LV", SD: "LAC", STL: "LA" };
const team = (t) => TEAM_FIX[t] ?? t;

// ------------------------------------------------------------------ time
/** Milliseconds of a New York wall-clock time "YYYY-MM-DD" "HH:MM". */
function nyMs(day, hm = "00:00") {
  const guess = Date.parse(`${day}T${hm}:00Z`);
  const off = (ms) => {
    const p = Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" }).formatToParts(new Date(ms)).map((x) => [x.type, x.value]));
    return Date.parse(`${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}:00Z`) - ms;
  };
  return guess - off(guess - off(guess));
}
const nyDay = (ms) => new Date(ms).toLocaleDateString("en-CA", { timeZone: "America/New_York" });

// ------------------------------------------------------------------ the classifier on the labelled set
const CLAIM = { b: "bigger", s: "smaller", i: "injury", p: "position", n: "neutral" };
const heldOut = (url) => parseInt(createHash("sha1").update(url).digest("hex").slice(0, 6), 16) % 10 < 3;
function scoreLabels() {
  const L = JSON.parse(readFileSync(LABELS, "utf8"));
  const parts = {};
  for (const part of ["dev", "held-out"]) {
    for (const sample of ["random", "enriched", "all"]) {
      const rows = L.items.filter((r) => (part === "held-out") === heldOut(r.url) && (sample === "all" || r.sample === sample));
      const conf = {};
      for (const r of rows) {
        const want = CLAIM[r.claim];
        const got = classifyRole(splitHeadline(r.title).text);
        conf[want] ??= {};
        conf[want][got] = (conf[want][got] ?? 0) + 1;
      }
      const per = {};
      for (const c of Object.values(CLAIM)) {
        const tp = conf[c]?.[c] ?? 0;
        const fn = Object.values(conf[c] ?? {}).reduce((a, b) => a + b, 0) - tp;
        const fp = Object.entries(conf).filter(([k]) => k !== c).reduce((a, [, v]) => a + (v[c] ?? 0), 0);
        per[c] = { support: tp + fn, predicted: tp + fp, precision: tp + fp ? tp / (tp + fp) : null, recall: tp + fn ? tp / (tp + fn) : null };
      }
      // Role claims together (bigger, smaller, position) against everything else: what the chip needs most.
      const isRole = (c) => c === "bigger" || c === "smaller" || c === "position";
      let tp = 0, fp = 0, fn = 0, right = 0;
      for (const r of rows) {
        const want = CLAIM[r.claim];
        const got = classifyRole(splitHeadline(r.title).text);
        if (want === got) right++;
        if (isRole(want) && got === want) tp++;
        else if (isRole(got) && got !== want) fp++;
        if (isRole(want) && got !== want) fn++;
      }
      parts[`${part}/${sample}`] = { n: rows.length, accuracy: rows.length ? right / rows.length : null, perClaim: per, roleClaims: { precision: tp + fp ? tp / (tp + fp) : null, recall: tp + fn ? tp / (tp + fn) : null, support: tp + fn }, confusion: conf };
    }
  }
  // The speaker rules on the labelled item pages (the paragraphs were read at labelling time and are not kept).
  return { labelled: L.items.length, guide: L.guide, parts, speaker: L.speakerCheck ?? null };
}

// ------------------------------------------------------------------ the backtest
function backtest() {
  const need = ["archive.json", "snap_counts_2026.csv.gz", "stats_player_week_2026.csv.gz", "games.csv"];
  const missing = need.filter((f) => !existsSync(`${CACHE}/${f}`));
  if (missing.length) throw new Error(`missing in ${CACHE}: ${missing.join(", ")}`);
  const archive = JSON.parse(readFileSync(`${CACHE}/archive.json`, "utf8"));

  // Schedule: 2026 regular season, kickoff in ms.
  const games = csv("games.csv").filter((g) => g.season === "2026" && g.game_type === "REG").map((g) => ({ id: g.game_id, week: Number(g.week), kickoff: nyMs(g.gameday, g.gametime || "13:00"), home: team(g.home_team), away: team(g.away_team), played: g.home_score !== "" }));
  const teamGames = new Map();
  for (const g of games) for (const t of [g.home, g.away]) teamGames.set(t, [...(teamGames.get(t) ?? []), g].sort((a, b) => a.kickoff - b.kickoff));

  // Usage by player: snap share (offense_pct) from snap_counts, opportunities from stats_player_week.
  const snaps = csv("snap_counts_2026.csv.gz").filter((r) => r.game_type === "REG" && SKILL.has(r.position));
  const stats = csv("stats_player_week_2026.csv.gz").filter((r) => r.season_type === "REG");
  const opp = new Map(stats.map((r) => [`${nameKey(r.player_display_name)}|${team(r.team)}|${r.week}`, Number(r.carries || 0) + Number(r.targets || 0)]));
  const players = new Map(); // key|team -> { pos, games: [{w, snap, opp}] }
  for (const r of snaps) {
    if (Number(r.offense_snaps || 0) <= 0) continue;
    const k = `${nameKey(r.player)}|${team(r.team)}`;
    const p = players.get(k) ?? { pos: r.position === "FB" ? "RB" : r.position, games: [] };
    const w = Number(r.week);
    p.games.push({ w, snap: Number(r.offense_pct), opp: opp.get(`${nameKey(r.player)}|${team(r.team)}|${w}`) ?? 0 });
    players.set(k, p);
  }
  const playedWeeks = new Map(); // team -> Set of weeks with a snap row (the game was played)
  for (const r of snaps) playedWeeks.set(team(r.team), (playedWeeks.get(team(r.team)) ?? new Set()).add(Number(r.week)));
  const lastPlayed = Math.max(...[...playedWeeks.values()].flatMap((s) => [...s]));

  // Headlines: claim, speaker, and the window their publish time lies in.
  const counts = { headlines: archive.length, byClaim: {}, byDating: {}, roleSkill: 0, noPlayer: 0, noTeam: 0, noMatch: 0, ambiguousDay: 0, noNextGame: 0, nextNotPlayed: 0, fewPrior: 0, fewControls: 0, events: 0 };
  const items = [];
  for (const a of archive) {
    const sp = splitHeadline(a.title);
    const claim = classifyRole(sp.text);
    counts.byClaim[claim] = (counts.byClaim[claim] ?? 0) + 1;
    counts.byDating[a.dating] = (counts.byDating[a.dating] ?? 0) + 1;
    const who = a.pageSpeaker ? { speaker: a.pageSpeaker, from: "page" } : speakerOf(null, a.title);
    items.push({ ...a, claim, player: sp.player, key: sp.player ? nameKey(sp.player) : null, team: sp.team, speaker: who.speaker, speakerFrom: who.from });
  }
  // A role headline in a week makes a player no one's control that week.
  const roleWindows = new Map(); // key|team -> [[from, to]]
  for (const it of items) if ((it.claim === "bigger" || it.claim === "smaller") && it.key && it.team) roleWindows.set(`${it.key}|${it.team}`, [...(roleWindows.get(`${it.key}|${it.team}`) ?? []), [it.from, it.to]]);

  const events = [];
  for (const it of items) {
    if (it.claim !== "bigger" && it.claim !== "smaller") continue;
    if (!it.player) { counts.noPlayer++; continue; }
    if (!it.team) { counts.noTeam++; continue; }
    const k = `${it.key}|${it.team}`;
    const p = players.get(k);
    if (!p) {
      // No skill-position (RB, WR, TE) snap row under this name and team: a quarterback, kicker or
      // defender, or a name spelled differently. The headline carries no position, so they count together.
      counts.noMatch++;
      continue;
    }
    counts.roleSkill++;
    // A game of his team inside the window the headline's time could lie in makes it ambiguous: dropped.
    const tg = teamGames.get(it.team) ?? [];
    if (tg.some((g) => g.kickoff > it.from && g.kickoff <= it.to)) { counts.ambiguousDay++; continue; }
    const next = tg.find((g) => g.kickoff > it.to);
    if (!next) { counts.noNextGame++; continue; }
    if (!playedWeeks.get(it.team)?.has(next.week)) { counts.nextNotPlayed++; continue; }
    const base = baselineOf(p.games, next.week);
    if (!base) { counts.fewPrior++; continue; }
    const g = p.games.find((x) => x.w === next.week);
    const nextSnap = g ? g.snap : 0;
    const nextOpp = g ? g.opp : 0;
    events.push({ ...it, pos: p.pos, week: next.week, gameId: next.id, base, nextSnap, nextOpp, signedSnap: signed(it.claim, nextSnap, base.snap), signedOpp: signed(it.claim, nextOpp, base.opp) });
  }
  // One event per player, claim and next game (the same story told twice counts once).
  const seen = new Set();
  const unique = events.filter((e) => (seen.has(`${e.key}|${e.team}|${e.week}|${e.claim}`) ? false : (seen.add(`${e.key}|${e.team}|${e.week}|${e.claim}`), true)));
  counts.duplicates = events.length - unique.length;

  const hasRole = (k, kickoff, prevKick) => (roleWindows.get(k) ?? []).some(([from, to]) => to > prevKick && from < kickoff);
  function controlsFor(e, week, claim) {
    const kick = games.find((g) => g.week === week && (g.home === e.team || g.away === e.team))?.kickoff ?? 0;
    const out = [];
    for (const [k, p] of players) {
      if (p.pos !== e.pos || k === `${e.key}|${e.team}`) continue;
      const t = k.split("|")[1];
      if (!playedWeeks.get(t)?.has(week)) continue;
      const tgame = (teamGames.get(t) ?? []).find((g) => g.week === week);
      const prev = (teamGames.get(t) ?? []).filter((g) => g.week < week).at(-1);
      if (tgame && hasRole(k, tgame.kickoff, prev?.kickoff ?? 0)) continue;
      const b = baselineOf(p.games, week);
      if (!b || Math.abs(b.snap - e.base.snap) > 0.05) continue;
      const g = p.games.find((x) => x.w === week);
      out.push({ s: signed(claim, g ? g.snap : 0, b.snap), o: signed(claim, g ? g.opp : 0, b.opp) });
    }
    void kick;
    return out;
  }
  const mean = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
  const scored = [];
  for (const e of unique) {
    const c = controlsFor(e, e.week, e.claim);
    if (c.length < 3) { counts.fewControls++; continue; }
    scored.push({ ...e, controls: c.length, excessSnap: e.signedSnap - mean(c.map((x) => x.s)), excessOpp: e.signedOpp - mean(c.map((x) => x.o)) });
  }
  counts.events = scored.length;

  const summary = (list) => {
    const ex = list.map((e) => e.excessSnap);
    const wk = list.map((e) => e.week);
    const c = clusteredT(ex, wk);
    const pos = ex.filter((x) => x > 0).length;
    const o = clusteredT(list.map((e) => e.excessOpp), wk);
    const raw = clusteredT(list.map((e) => e.signedSnap), wk);
    return { n: list.length, weeks: c.groups, excessSnap: c.mean, se: c.se, t: c.t, positive: pos, binomialP: list.length ? binomialP(pos, list.length) : null, rawSignedSnap: raw.mean, rawT: raw.t, excessOpp: o.mean, oppT: o.t };
  };
  const all = summary(scored);
  const passed = passes(scored.map((e) => e.excessSnap), scored.map((e) => e.week));

  // Placebo: each event moved to another of the player's games (at least two prior, no role headline that week).
  const rnd = mulberry32(20261207);
  let placeboPasses = 0;
  const DRAWS = 200;
  for (let d = 0; d < DRAWS; d++) {
    const ex = [];
    const wk = [];
    for (const e of scored) {
      const p = players.get(`${e.key}|${e.team}`);
      const options = [...(playedWeeks.get(e.team) ?? [])].filter((w) => w !== e.week && baselineOf(p.games, w) && !hasRole(`${e.key}|${e.team}`, (teamGames.get(e.team) ?? []).find((g) => g.week === w)?.kickoff ?? 0, (teamGames.get(e.team) ?? []).filter((g) => g.week < w).at(-1)?.kickoff ?? 0));
      if (!options.length) continue;
      const w = options[Math.floor(rnd() * options.length)];
      const b = baselineOf(p.games, w);
      const g = p.games.find((x) => x.w === w);
      const pe = { ...e, base: b };
      const c = controlsFor(pe, w, e.claim);
      if (c.length < 3) continue;
      ex.push(signed(e.claim, g ? g.snap : 0, b.snap) - mean(c.map((x) => x.s)));
      wk.push(w);
    }
    if (ex.length >= 60 && passes(ex, wk)) placeboPasses++;
  }
  const placebo = { draws: DRAWS, passed: placeboPasses, rate: placeboPasses / DRAWS, clean: placeboPasses / DRAWS <= 0.1 };

  const verdict = scored.length < 60 ? "too few to tell" : !placebo.clean ? "void" : passed ? "passed" : "did not pass";
  const by = (f) => Object.fromEntries([...new Set(scored.map(f))].sort().map((k) => [k, summary(scored.filter((e) => f(e) === k))]));
  const byWeek = Object.fromEntries([...new Set(scored.map((e) => e.week))].sort((a, b) => a - b).map((w) => [String(w), scored.filter((e) => e.week === w).length]));
  const pct = (x) => (x == null ? "–" : `${x >= 0 ? "+" : "−"}${Math.abs(x * 100).toFixed(1)} pts`);
  const headline = verdict === "too few to tell"
    ? `Too few to tell: ${scored.length} role headlines could be graded against similar players (60 needed). Role news stays context only.`
    : verdict === "void"
      ? `Void: the placebo passed ${placeboPasses} of ${DRAWS} times, so the method cannot tell news from noise here. Role news stays context only.`
      : `${verdict === "passed" ? "Passed" : "Did not pass"}: on ${scored.length} role headlines (2026 weeks ${Math.min(...scored.map((e) => e.week))}–${Math.max(...scored.map((e) => e.week))}), the player's next-game snap share moved the claimed way by ${pct(all.excessSnap)} more than similar players' (t ${all.t?.toFixed(2) ?? "–"}; ${all.positive} of ${all.n} above them, binomial p ${all.binomialP?.toFixed(3) ?? "–"}). Before the controls the raw move was ${pct(all.rawSignedSnap)}.${verdict === "passed" ? "" : " Role news stays context only."}`;
  return {
    verdict,
    headline,
    lastPlayedWeek: lastPlayed,
    counts,
    all,
    byClaim: by((e) => e.claim),
    bySpeaker: by((e) => (isCoach(e.speaker) ? "coach, coordinator or GM" : "reporter or not named")),
    byPos: by((e) => e.pos),
    byDating: by((e) => e.dating),
    byWeek,
    placebo,
    examples: scored.slice().sort((a, b) => b.week - a.week || a.player.localeCompare(b.player)).slice(0, 12).map((e) => ({ title: e.title, url: e.url, week: e.week, claim: e.claim, speaker: e.speaker, baseSnap: round(e.base.snap), nextSnap: round(e.nextSnap), excessSnap: round(e.excessSnap) })),
  };
}
const round = (x, d = 3) => (x == null ? null : Math.round(x * 10 ** d) / 10 ** d);

const classifier = scoreLabels();
const history = backtest();
const results = { generatedAt: new Date().toISOString(), registerId: HISTORY_ID, version: ROLE_VERSION, classifier, history };
const body = `// Generated by \`node scripts/backtest-nfl-role-news.mjs\`. Do not edit by hand.
/** Register entry ${HISTORY_ID}: the role-v1 claim rules on the hand-labelled headlines, and the history backtest on nflverse usage. */
export const nflRoleNewsResults = ${JSON.stringify(results, (k, v) => (typeof v === "number" ? round(v, 4) : v), 1)} as const;
`;
writeFileSync(OUT, body);
console.log(history.headline);
console.log(JSON.stringify({ counts: history.counts, placebo: history.placebo, classifier: classifier.parts["held-out/all"].roleClaims }, null, 1));
