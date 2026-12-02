// Anchor rules for the archive tests registered 2026-12-02. FROZEN before any result was read.
//
// An anchor is the scheduled time every horizon counts back from (1d, 7d, 30d, G, S). It is
// never a close that depends on the outcome. Inputs are text (titles, questions, tickers,
// slugs), schedule fields known in advance (open_time, created_at, end_date) and the frozen
// tables built by build-tables.mjs from those same fields. No result field is read.
// A market with no anchor by these rules is left out, and the caller counts it under
// the returned `drop` reason.
//
// Kalshi (entry 2026-12-02-archive-calibration-atlas, "anchors", rules 1-3):
//   1. Scheduled categories (weather, economics, crypto, financial; kalshi-classify.mjs),
//      when the title reads as a fixed-time reading (scheduledText): the ticker hour when the
//      event ticker carries one (hourly ladders, ...H1500 / YYMMMDDHH); else, for a day-coded
//      ticker outside economics, the ticker date (+ series day offset) at the series clock;
//      else, for weather, crypto and financial, and for economics titles that name no fixed
//      release or meeting, the text rule 2 (checker correction 2026-12-01: monthly cumulative
//      questions such as 'Rain in NYC in Aug 2024?' close when they happen);
//      else (economics releases) F2: the first occurrence of the series' most common New York close clock (clockAny)
//      at or after close_time - 2h (release times drift by minutes; a strict 'at or after'
//      pushed 08:30 closes to 08:25 the next day). close_time is used ONLY here, because a fixed-time
//      reading closes on schedule whatever the outcome. If close_time is missing: the ticker
//      date (+ the series day offset) at the series clock, else the title date, else no anchor.
//      A title in these categories that reads as a path or deadline ('hit', 'before', 'how
//      high', 'when will' ...) takes rule 2 instead, so its anchor never moves with the outcome.
//   2. Other non-sports series and sports outrights (F1): (a) the last date after 'by',
//      'before', 'on', 'in' or 'scheduled for' in the title; else (b) a YYMMMDD day code in
//      event_ticker (a month code YYMMM is not enough); else no
//      anchor. The time of day also comes from the words: 'before <date>' (and a month or
//      year after 'by'/'before') -> 00:00 New York; other title dates -> 23:59:59 New York; a
//      ticker date alone -> 00:00 New York (mention series date the ticker the day after the
//      event). A 'next ...' title with no date in the words, and a title date already past
//      at open_time (a typo such as 'before 2025' on a 2025 market), get no anchor. Neither
//      close_time nor any clock learned from closes is used. A title marking a start date
//      ('(Starting ...)') gives no anchor.
//   3. Games, spreads, totals and player props (event ticker 'YYMMMDD' + team codes):
//      kickoff from the Polymarket lookup (league, ticker date, team pair) when there is one,
//      with G allowed; otherwise 00:00 New York on the ticker date, with G allowed only for
//      NFL, NCAAF, NBA, NHL, NCAAMB and WNBA. Other leagues, MLB included, with no lookup:
//      no G and 1d only, counted back from 00:00 New York on the ticker date (cells.mjs
//      horizonsFor).
// Polymarket ("anchors", rules 4-6):
//   4. Sports and esports, and any market whose slug starts with a sports league prefix and
//      carries a date (slug '<league>-...-YYYY-MM-DD[-...]'): kickoff = end_date if its New
//      York date equals the slug date; else end_date - 7 days if that New York date equals the
//      slug date; else no anchor. Never end_date as a fallback. No slug date: no anchor.
//      Esports, MMA/boxing and any 23:59 New York end_date are not kickoffs: no G (checker
//      correction 2026-12-01).
//   5. Deadline, economics, politics, world, culture, tech, crypto-other, stocks/finance,
//      'other', crypto price thresholds and touches, weather 'other': the date parsed from
//      the question if there is one, else end_date. If they differ by more than 1 day, the
//      question date is used and the change is counted (rule 'question date').
//   6. Interval markets (crypto and stock up/down, crypto close-on-date, intraday strikes,
//      range buckets) and weather daily highs: end_date, the interval end.

import { readFileSync, existsSync } from "node:fs";
import { MIN, HOUR, DAY, nyDate, nyWall, nyMinuteOfDay, addDays, dayDiff, lastDayOfMonth } from "./archive-io.mjs";
import { classifyKalshiSeries, SCHEDULED_CATS, scheduledText } from "./kalshi-classify.mjs";
import { isSportsSlug } from "./polymarket-classify.mjs";

const HERE = new URL("./", import.meta.url);
const MONTHS = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, sept: 9, oct: 10, nov: 11, dec: 12 };
const MON_RE = "(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\\.?";
const pad = (n) => String(n).padStart(2, "0");
const ymd = (y, m, d) => `${y}-${pad(m)}-${pad(d)}`;
const validDate = (y, m, d) => m >= 1 && m <= 12 && d >= 1 && d <= lastDayOfMonth(y, m);

// ============================== text dates ==============================

/** Kalshi event-ticker date code: the part after the first '-'.
 *  '25NOV17' -> day; '25NOV' -> month (precision 'month', date = last day);
 *  '25NOV14H1500' or '25NOV1416' -> day + hour. Returns null when the code has no date. */
export function parseTickerDate(eventTicker) {
  const code = String(eventTicker ?? "").split("-")[1] ?? "";
  const m = code.match(/^(\d{2})(JAN|FEB|MAR|APR|MAY|JUN|JUL|AUG|SEP|OCT|NOV|DEC)(\d{2})?(?:H(\d{2})(\d{2})|(\d{2})(?![0-9]))?/);
  if (!m) return null;
  const y = 2000 + +m[1], mo = MONTHS[m[2].toLowerCase()];
  if (!m[3]) return { date: ymd(y, mo, lastDayOfMonth(y, mo)), precision: "month", hour: null, rest: code.slice(m[0].length) };
  const d = +m[3];
  if (!validDate(y, mo, d)) return null;
  let hour = null, minute = 0;
  if (m[4] != null) { hour = +m[4]; minute = +m[5]; } else if (m[6] != null) { hour = +m[6]; }
  if (hour != null && (hour > 23 || minute > 59)) return null;
  return { date: ymd(y, mo, d), precision: "day", hour: hour == null ? null : hour * 60 + minute, rest: code.slice(m[0].length) };
}

/** Text date after 'by', 'before', 'on', 'in' or 'scheduled for' (Kalshi titles; also used for Polymarket
 *  questions). refDate ('YYYY-MM-DD', known in advance: the ticker year, open_time or
 *  created_at) supplies a missing year: the first such day on or after refDate - backDays
 *  (30 for Kalshi ticker dates, which often fall a day after the event; 0 for Polymarket
 *  created_at), and the first such month whose last day is on or after refDate - 31 days.
 *  Returns the LAST qualifying date in the text, as { date, precision, prep } where date is
 *  the day the text names: day -> that day; month or year after 'before'/'by' -> the first
 *  day of that period; after 'in'/'on' -> the last day of that period. Null if none. */
export function parseTextDate(text, refDate, backDays = 30) {
  const t = String(text ?? "").replace(/\*/g, "").replace(/\s+/g, " ");
  const found = [];
  // group 1: preposition; group 2: 'end of' (then a month or year means its last day)
  const prep = "\\b(by|before|on|in|scheduled for)\\s+((?:the\\s+)?end\\s+of\\s+)?";
  const refY = refDate ? +refDate.slice(0, 4) : null;
  const pickYear = (mo, d) => {
    if (!refDate) return null;
    // first such date on or after refDate - 30 days (a title often names an event a day or two
    // before the ticker date, e.g. ticker 25OCT22 'on October 21st')
    const lo = addDays(refDate, -backDays);
    for (const y of [refY - 1, refY, refY + 1]) { if (validDate(y, mo, d) && ymd(y, mo, d) >= lo) return y; }
    return refY + 1;
  };
  const periodDay = (p, endOf, y, mo) => {
    const first = !endOf && (p === "by" || p === "before");
    return mo ? (first ? ymd(y, mo, 1) : ymd(y, mo, lastDayOfMonth(y, mo))) : (first ? ymd(y, 1, 1) : ymd(y, 12, 31));
  };
  let re = new RegExp(prep + MON_RE + "\\s+(\\d{1,2})(?!\\d)(?:st|nd|rd|th)?(?:,?\\s+(\\d{4}))?", "gi");
  for (const m of t.matchAll(re)) {
    const mo = MONTHS[m[3].toLowerCase().slice(0, 3)], d = +m[4];
    const y = m[5] ? +m[5] : pickYear(mo, d);
    if (y && validDate(y, mo, d)) found.push({ i: m.index, date: ymd(y, mo, d), precision: "day", prep: m[1].toLowerCase() });
  }
  re = new RegExp(prep + "(\\d{1,2})/(\\d{1,2})/(\\d{2,4})\\b", "gi");
  for (const m of t.matchAll(re)) {
    const mo = +m[3], d = +m[4]; let y = +m[5]; if (y < 100) y += 2000;
    if (validDate(y, mo, d)) found.push({ i: m.index, date: ymd(y, mo, d), precision: "day", prep: m[1].toLowerCase() });
  }
  re = new RegExp(prep + "(\\d{4})-(\\d{2})-(\\d{2})\\b", "gi");
  for (const m of t.matchAll(re)) { const y = +m[3], mo = +m[4], d = +m[5]; if (validDate(y, mo, d)) found.push({ i: m.index, date: ymd(y, mo, d), precision: "day", prep: m[1].toLowerCase() }); }
  re = new RegExp(prep + MON_RE + "(?:,?\\s+(\\d{4}))?(?!\\s*\\d)(?![a-z])", "gi");
  for (const m of t.matchAll(re)) {
    if (found.some((f) => f.i === m.index)) continue;
    const p = m[1].toLowerCase(), mo = MONTHS[m[3].toLowerCase().slice(0, 3)];
    let y = m[4] ? +m[4] : null;
    if (!y) {
      // a month with no year: the first one whose last day is on or after refDate - max(backDays, 31)
      // (a question written in early January about 'December' means the December just ended)
      if (!refDate) continue; const lo = addDays(refDate, -Math.max(backDays, 31));
      y = [refY - 1, refY, refY + 1].find((yy) => ymd(yy, mo, lastDayOfMonth(yy, mo)) >= lo);
    }
    found.push({ i: m.index, date: periodDay(p, !!m[2], y, mo), precision: "month", prep: p });
  }
  re = new RegExp(prep + "(20\\d{2})(?![\\d/-])", "gi");
  for (const m of t.matchAll(re)) {
    const p = m[1].toLowerCase(), y = +m[3];
    found.push({ i: m.index, date: periodDay(p, !!m[2], y, null), precision: "year", prep: p });
  }
  if (!found.length) return null;
  found.sort((a, b) => a.i - b.i);
  const f = found[found.length - 1];
  return { date: f.date, precision: f.precision, prep: f.prep };
}

// ============================== frozen tables ==============================

let _series = null, _aliases = null, _kickoffs = null;
function loadJson(name) { const u = new URL(name, HERE); if (!existsSync(u)) throw new Error(`missing frozen table ${name}; run scripts/atlas/build-tables.mjs`); return JSON.parse(readFileSync(u, "utf8")); }
/** kalshi-series.json: series -> { title0, cat, clock, offset, hourly, n }. */
export function kalshiSeriesTable() { return (_series ??= loadJson("kalshi-series.json")); }
/** team-aliases.json: { leagues: { NFL: { kalshiToPoly: {...}, polyToKalshi: {...} }, ... } }. */
export function teamAliases() { return (_aliases ??= loadJson("team-aliases.json")); }
/** kickoffs.json: { 'NFL|2025-09-21|kc|nyg': kickoffMs, ... } (Polymarket codes, sorted pair). */
export function kickoffTable() { return (_kickoffs ??= loadJson("kickoffs.json")); }

// ============================== Kalshi ==============================

/** Kalshi game series -> league. Only these get the kickoff lookup and team-pair parsing. */
export const KALSHI_GAME_LEAGUE = { NFL: "NFL", NCAAF: "NCAAF", NBA: "NBA", NHL: "NHL", MLB: "MLB", NCAAMB: "NCAAMB", WNBA: "WNBA" };
/** Leagues whose Kalshi games get G at 00:00 New York when no kickoff lookup exists (F4). */
export const KALSHI_MIDNIGHT_G = new Set(["NFL", "NCAAF", "NBA", "NHL", "NCAAMB", "WNBA"]);
/** Kalshi league code -> Polymarket slug league. */
export const POLY_LEAGUE_OF = { NFL: "nfl", NCAAF: "cfb", NBA: "nba", NHL: "nhl", MLB: "mlb", NCAAMB: "cbb", WNBA: "wnba" };

/** League of a Kalshi game-type series (KXNFLGAME, KXNBASPREAD, KXNFLANYTD, ...) or null. */
export function kalshiGameLeague(series) {
  const m = String(series).match(/^KX(NFL|NCAAF|NBA|NHL|MLB|NCAAMB|WNBA)(?!.*(SERIES|CHAMP|MVP|WINS|DIV|CONF|ROTY|DRAFT|PLAYOFF|TITLE|LEADER|COACH))/);
  return m ? KALSHI_GAME_LEAGUE[m[1]] : null;
}

/** Split the team letters of a Kalshi game event code into two team codes known for the
 *  league (codes come from the game-winner market suffixes, frozen in team-aliases.json).
 *  Returns [a, b] in ticker order, or null if no unique split. */
export function splitKalshiTeams(league, letters) {
  const codes = teamAliases().leagues?.[league]?.kalshiCodes;
  if (!codes) return null;
  const set = new Set(codes); const out = [];
  for (let i = 2; i <= letters.length - 2; i++) { const a = letters.slice(0, i), b = letters.slice(i); if (set.has(a) && set.has(b)) out.push([a, b]); }
  return out.length === 1 ? out[0] : null;
}

/** Kickoff (ms) for a Kalshi game from the Polymarket lookup, or null. */
export function kickoffForKalshi(league, date, pair) {
  const al = teamAliases().leagues?.[league]; if (!al || !pair) return null;
  const p = pair.map((c) => al.kalshiToPoly[c]); if (p.some((x) => !x)) return null;
  const key = `${league}|${date}|${[...p].sort().join("|")}`;
  const v = kickoffTable()[key];
  return typeof v === "number" ? v : null;
}

/**
 * Kalshi anchor.
 * @param m { ticker, event_ticker, title, open_time (ms) } - close_time is NOT an input.
 * @returns { anchor, rule, gT (ms|null), sOk (bool), cat, atlasCat } or { drop, cat }
 */
export function kalshiAnchor(m) {
  const series = String(m.event_ticker ?? "").split("-")[0];
  const info = kalshiSeriesTable()[series];
  const c = classifyKalshiSeries(series, info ? info.title0 : m.title);
  const cat = c.cat;
  if (c.bet === "parlay") return { drop: "parlay (excluded)", cat };
  const clock = info && info.clock != null ? info.clock : null;
  const offset = info && info.offset != null ? info.offset : 0;
  const td = parseTickerDate(m.event_ticker);
  const refDate = td ? td.date : (Number.isFinite(m.open_time) ? nyDate(m.open_time) : null);

  // 3. games, spreads, totals, props
  if (cat === "sports" && ["game/match winner", "spread", "total", "player prop"].includes(c.bet)) {
    if (!td || td.precision !== "day") return { drop: "no anchor: game ticker has no date", cat };
    const league = kalshiGameLeague(series);
    if (league) {
      const letters = (td.rest.match(/^[A-Z]+/) || [""])[0];
      const pair = splitKalshiTeams(league, letters);
      const k = pair ? kickoffForKalshi(league, td.date, pair) : null;
      if (k != null) return { anchor: k, rule: "kalshi game: Polymarket kickoff", gT: k - HOUR, sOk: false, cat, league, pair };
      const mid = nyWall(td.date, 0);
      return { anchor: mid, rule: "kalshi game: 00:00 New York on ticker date", gT: KALSHI_MIDNIGHT_G.has(league) ? mid : null, sOk: false, cat, league, pair };
    }
    return { anchor: nyWall(td.date, 0), rule: "kalshi game (other league): 00:00 New York on ticker date, no G", gT: null, sOk: false, cat, league: c.league };
  }

  // 1. scheduled categories
  if (SCHEDULED_CATS.has(cat)) {
    const hourly = !!(info && info.hourly);
    // A question that reads as a path or deadline ('hit', 'before', 'how high') is not a fixed-time
    // reading: its close can depend on the outcome, so it takes the text rule below (F1).
    if (!scheduledText(m.title)) return textAnchor(m, td, refDate, clock, cat, "kalshi scheduled-category deadline: ");
    if (td && td.hour != null) {
      // ticker names the hour: hourly ladders and daily-at-hour series alike (same instant as F2 rounding up)
      return { anchor: nyWall(td.date, td.hour), rule: hourly ? "kalshi scheduled: ticker hour (hourly ladder)" : "kalshi scheduled: ticker hour", gT: null, sOk: hourly && (cat === "crypto" || cat.startsWith("financial")), cat };
    }
    // Day-coded ticker outside economics: the ticker date (+ series day offset) at the series clock.
    // Text only; on schedule this is the same instant as F2.
    if (td && td.precision === "day" && cat !== "economics and the Fed" && clock != null)
      return { anchor: nyWall(addDays(td.date, offset), clock), rule: "kalshi scheduled: ticker date + series clock", gT: null, sOk: false, cat };
    // Checker correction 2026-12-01: F2 reads close_time, so it is kept only for an economics title
    // that names a scheduled release or meeting. Monthly cumulative questions in the other three
    // categories ('Rain in NYC in Aug 2024?', 'more than 75 tornadoes in October?', 'snow more than
    // 5.2 inches in February') and economics questions with no release ('cut rates below 5.25%?')
    // close early when they happen, so F2 put their anchor at the outcome. They take the text rule.
    const plain = String(m.title ?? "").replace(/\*/g, "");
    if (cat !== "economics and the Fed" || !RELEASE.test(plain) || NOT_RELEASE.test(plain))
      return textAnchor(m, td, refDate, clock, cat, "kalshi scheduled category, no fixed release: ");
    // F2: the first occurrence of the series' most common New York close clock (clockAny) at or
    // after close_time. Allowed only here, because a fixed-time reading closes on schedule
    // whatever the outcome. Release times drift by minutes (clock 08:25, close 08:30), so the
    // search starts 2 hours before close_time; a strict 'after' pushed those to the next day.
    const ck = info && info.clockAny != null ? info.clockAny : clock;
    if (Number.isFinite(m.close_time) && ck != null) {
      const from = m.close_time - 2 * HOUR; let d = nyDate(from), a = nyWall(d, ck);
      if (a < from) a = nyWall(addDays(d, 1), ck);
      return { anchor: a, rule: "kalshi scheduled: series clock at or after close_time - 2h (F2)", gT: null, sOk: false, cat };
    }
    if (td) {
      if (clock == null) return { drop: "no anchor: series has no clock", cat };
      return { anchor: nyWall(addDays(td.date, offset), clock), rule: "kalshi scheduled: ticker date + series clock", gT: null, sOk: false, cat };
    }
    const tx = parseTextDate(m.title, refDate);
    if (tx && clock != null) return { anchor: nyWall(tx.date, clock), rule: "kalshi scheduled: title date + series clock", gT: null, sOk: false, cat };
    return { drop: "no anchor: no text date", cat };
  }

  // 2. everything else, text only (F1)
  return textAnchor(m, td, refDate, clock, cat, "kalshi text: ");
}

/** Economics titles that name a release or meeting on a fixed schedule (F2 may use close_time). */
const RELEASE = /\b(CPI|Consumer Price Index|PCE|GDP|HICP|PMI|inflation|unemployment rate|jobs be added|jobless claims|job openings|retail sales|egg prices|mortgage|screened by the TSA|federal funds rate|meeting|dot plot)\b/i;
const NOT_RELEASE = /\b(inflation checks|Inflation Reduction Act|cut rates below|vote for|taper|recession|by (the )?end of|by Q\d)\b/i;

/** F1 text anchor. The clock comes from the words, never from closes: 'before <day>' and a
 *  month or year after 'by'/'before' (already turned into its first day) -> 00:00 New York;
 *  every other date -> 23:59:59 New York that day. A ticker that marks a START date
 *  ('(Starting ...)' in the title, e.g. playoff series) gives no anchor. */
function textAnchor(m, td, refDate, clock, cat, prefix) {
  const title = String(m.title ?? "");
  if (/\(Starting\b/i.test(title)) return { drop: "no anchor: ticker date is a start date", cat };
  const tx = parseTextDate(title, refDate);
  if (tx) {
    const startOfDay = tx.prep === "before" || (tx.prep === "by" && tx.precision !== "day");
    const a = startOfDay ? nyWall(tx.date, 0) : nyWall(tx.date, 1440) - 1000;
    // a date already past when the market opened is a typo in the title ('before 2025' on a 2025 market)
    if (Number.isFinite(m.open_time) && a < m.open_time) return { drop: "no anchor: title date before open", cat };
    return { anchor: a, rule: prefix + (startOfDay ? "title date, 00:00 New York" : "title date, 23:59:59 New York"), gT: null, sOk: false, cat };
  }
  // A 'next ...' event (next press briefing, next earnings call) has no date in the words; its
  // ticker date can be a deadline weeks after the event, so it gets no anchor.
  if (/\bnext\b/i.test(title)) return { drop: "no anchor: 'next' event, no date in text", cat };
  // Ticker date alone: 00:00 New York. Mention and similar series often date the ticker the day
  // AFTER the event, so a 23:59 anchor could put T (1d) after the event.
  // Only a day code (YYMMMDD) counts, as registered; a month code (YYMMM) names no day
  // ('Powell ... at his Mar 2025 press conference', ticker 25MAR = Mar 31, 12 days after the event).
  if (td && td.precision === "day") return { anchor: nyWall(td.date, 0), rule: prefix + "ticker date, 00:00 New York", gT: null, sOk: false, cat };
  if (td) return { drop: "no anchor: ticker gives only a month", cat };
  return { drop: "no anchor: no text date", cat };
}

// ============================== Polymarket ==============================

const SLUG_DATE = /-(\d{4})-(\d{2})-(\d{2})(?=-|$)/;
/** Date written in a slug ('YYYY-MM-DD') or null. */
export function slugDate(slug) { const m = String(slug ?? "").match(SLUG_DATE); return m && validDate(+m[1], +m[2], +m[3]) ? `${m[1]}-${m[2]}-${m[3]}` : null; }

/** F3 kickoff: end_date if its New York date equals the slug date; else end_date - 7d if that
 *  New York date equals the slug date; else null. Never end_date as a fallback. */
export function polyKickoff(slug, endMs) {
  const sd = slugDate(slug);
  if (!sd || !Number.isFinite(endMs)) return { kickoff: null, sd, how: !sd ? "no slug date" : "no end_date" };
  if (nyDate(endMs) === sd) return { kickoff: endMs, sd, how: "end_date" };
  if (nyDate(endMs - 7 * DAY) === sd) return { kickoff: endMs - 7 * DAY, sd, how: "end_date - 7d" };
  return { kickoff: null, sd, how: "kickoff not resolvable" };
}

/** Question date (F5): a date after by/before/on/in in the question, as an instant. Day dates
 *  after 'before' -> 00:00 New York that day; other day dates -> 23:59:59 New York that day.
 *  refMs (created_at, else end_date) supplies a missing year. */
export function questionDate(question, refMs) {
  const ref = Number.isFinite(refMs) ? nyDate(refMs) : null;
  const tx = parseTextDate(question, ref, 0);
  if (!tx) return null;
  const startOfPeriod = tx.prep === "before" || (tx.prep === "by" && tx.precision !== "day");
  const t = startOfPeriod ? nyWall(tx.date, 0) : nyWall(tx.date, 1439) + 59000;
  return { ms: t, ...tx };
}

const INTERVAL_MIN = { "5m": 5, "15m": 15, "30m": 30, "1h": 60, "4h": 240, daily: 1440, weekly: 10080 };
/** Up/down interval start: the unix time in the slug (e.g. btc-updown-15m-1767255300), else
 *  end_date minus the interval. */
export function upDownStart(slug, endMs, interval) {
  const m = String(slug ?? "").match(/-(\d{10})(?:-|$)/);
  if (m) return { start: +m[1] * 1000, how: "slug unix time" };
  const len = INTERVAL_MIN[interval];
  if (!len || !Number.isFinite(endMs)) return { start: null, how: "no interval" };
  return { start: endMs - len * MIN, how: "end_date minus interval" };
}

/** Which Polymarket anchor rule a classify.mjs [cat, sub] pair takes. */
export function polyRuleOf(cat, sub, slug) {
  if (cat.startsWith("sports") || cat === "esports" || isSportsSlug(slug)) return "game";
  if (cat === "crypto up/down" || cat === "stocks/index up/down") return "interval";
  if (cat === "crypto price" && ["close above/below on a date", "intraday strike", "range bucket"].includes(sub)) return "interval";
  if (cat === "weather/climate" && sub === "daily city high") return "interval";
  return "deadline";
}

/**
 * Polymarket anchor.
 * @param m { slug, question, end (ms), created (ms), cat, sub } from classify.mjs - no result field.
 * @returns { anchor, rule, gT, sT, sStart, qDate (ms|null), qChanged } or { drop }
 */
export function polymarketAnchor(m) {
  const rule = polyRuleOf(m.cat, m.sub, m.slug);
  if (rule === "game") {
    const k = polyKickoff(m.slug, m.end);
    if (k.kickoff == null) return { drop: k.how === "no slug date" ? "no anchor: no slug date" : "no anchor: kickoff not resolvable", rule };
    // Checker correction 2026-12-01: in two leagues end_date is not the start. Esports series
    // markets end about 2 h after their own game-1 market (lol-mkoi-fnc-2025-10-19 ends 14:00Z,
    // its game1 and game2 end 12:00Z; 494 of 662 series with a game-1 market), and MMA/boxing
    // cards end at 23:59:59 New York (504 of 639). Kickoff - 1 h would fall inside the event,
    // so these keep the slug-date anchor for 1d/7d/30d but get no G. Same for any 23:59 end.
    if (m.cat === "esports" || m.cat === "sports: MMA/boxing" || nyMinuteOfDay(k.kickoff) === 1439)
      return { anchor: k.kickoff, rule: `game date, end_date not a kickoff (${k.how}), no G`, gT: null, sT: null, qDate: null, qChanged: false };
    return { anchor: k.kickoff, rule: `game kickoff (${k.how})`, gT: k.kickoff - HOUR, sT: null, qDate: null, qChanged: false };
  }
  if (rule === "interval") {
    if (!Number.isFinite(m.end)) return { drop: "no anchor: no end_date", rule };
    let sT = null, sStart = null;
    if (m.cat === "crypto up/down" || m.cat === "stocks/index up/down") {
      const s = upDownStart(m.slug, m.end, m.sub);
      if (s.start != null && s.start < m.end) { sStart = s.start; sT = s.start + (m.end - s.start) / 2; }
    }
    return { anchor: m.end, rule: "interval end (end_date)", gT: null, sT, sStart, qDate: null, qChanged: false };
  }
  // deadline
  const q = questionDate(m.question, Number.isFinite(m.created) ? m.created : m.end);
  if (!Number.isFinite(m.end)) {
    if (q) return { anchor: q.ms, rule: "question date (no end_date)", gT: null, sT: null, qDate: q.ms, qChanged: true };
    return { drop: "no anchor: no end_date and no question date", rule };
  }
  // Economic data 'in <month>' / 'in <year>' names the period measured; the release (end_date)
  // follows it by days or weeks. If end_date is 0-60 days after that period, end_date is the event.
  if (q && q.prep === "in" && q.precision !== "day" && (m.cat === "economics" || ECON_DATA.test(m.question)) && m.end > q.ms && m.end - q.ms <= 60 * DAY)
    return { anchor: m.end, rule: "end_date (economic data released after the period named)", gT: null, sT: null, qDate: null, qChanged: false };
  // 'in <month>' / 'in <year>' names a window; an end_date inside that window is the scheduled
  // date within it (election day, meeting day), so it is kept.
  if (q && q.prep === "in" && q.precision !== "day" && m.end <= q.ms && nyDate(m.end) >= periodStart(q))
    return { anchor: m.end, rule: "end_date (inside the period named)", gT: null, sT: null, qDate: q.ms, qChanged: false };
  if (q && Math.abs(q.ms - m.end) > DAY) return { anchor: q.ms, rule: "question date (differs from end_date by more than 1 day)", gT: null, sT: null, qDate: q.ms, qChanged: true };
  return { anchor: m.end, rule: q ? "end_date (question date within 1 day)" : "end_date (no question date)", gT: null, sT: null, qDate: q ? q.ms : null, qChanged: false };
}

const ECON_DATA = /\b(inflation|CPI|GDP|jobs|unemployment|payrolls?|eggs?|border encounters|home value|gas price|rent)\b/i;
function periodStart(q) { return q.precision === "year" ? q.date.slice(0, 4) + "-01-01" : q.date.slice(0, 8) + "01"; }

/** F5: the question's own date is before forecast time T: decided, awaiting settlement. */
export const decidedBeforeT = (qDateMs, T) => qDateMs != null && qDateMs < T;

// ============================== same-question pairing (entry 3) ==============================

/** Parse a Polymarket game slug '<league>-<a>-<b>-YYYY-MM-DD[-suffix]' into its parts. */
export function parsePolyGameSlug(slug) {
  const m = String(slug ?? "").match(/^([a-z0-9]+)-([a-z0-9]+)-([a-z0-9]+)-(\d{4}-\d{2}-\d{2})(?:-(.*))?$/);
  return m ? { league: m[1], a: m[2], b: m[3], date: m[4], suffix: m[5] ?? "" } : null;
}

/** Kalshi game event -> { league, date, pair (Kalshi codes), polyPair (Polymarket codes) } or null. */
export function kalshiGameKey(eventTicker) {
  const series = String(eventTicker ?? "").split("-")[0];
  const league = kalshiGameLeague(series); if (!league) return null;
  const td = parseTickerDate(eventTicker); if (!td || td.precision !== "day") return null;
  const letters = (td.rest.match(/^[A-Z]+/) || [""])[0];
  const pair = splitKalshiTeams(league, letters); if (!pair) return null;
  const al = teamAliases().leagues[league];
  const polyPair = pair.map((c) => al.kalshiToPoly[c] ?? null);
  return { league, date: td.date, pair, polyPair: polyPair.every(Boolean) ? polyPair : null };
}

export { nyMinuteOfDay };
