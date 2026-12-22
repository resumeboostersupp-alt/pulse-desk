// Register entry 2026-12-02-props-sportsbook-line (plan item 7): the sportsbook's over/under on the same player
// line, as a second view beside Kalshi's price on the near-even rung. Pure parts only: reading Bovada's event page
// data, removing the margin, matching a Kalshi rung "X or more" to a book line of exactly X - 0.5 (never
// interpolated), choosing the unit, and deciding when the entry is decided. The collector is
// props-book-line.server.ts; the scoring is scripts/backtest-props-sportsbook-line.mjs.
//
// Checked 2026-12-02 with two light requests (the NFL list and one game's page): Bovada lists NFL player
// over/unders as "Total Rushing Yards - <Player> (<TEAM>)", "Total Receiving Yards - ...", "Total Receptions - ...",
// market key "2W-OU", period "Game", Over and Under at one half-point handicap. So the entry is not withdrawn.
import { afterWeek, easternDay, nflWeekOf, passRule, shuffledPlacebo, simulatedNull, type RuleResult, type ScoreUnit, type Stat } from "./props-score.ts";

export const REGISTER_ID = "2026-12-02-props-sportsbook-line";
/** The devig method entry 2026-12-02-devig-method selected (devig-results.ts: adopted "power"), fixed here. */
export const MARGIN_METHOD = "power" as const;
/** Kalshi and book prices further apart in time than this are not a pair. */
export const PAIR_GAP_MS = 10 * 60_000;
/** Pairs closer to kickoff than this are not written; the unit is the last pair written. */
export const MIN_HOURS_BEFORE = 2;
/** The live page's rule for a usable Kalshi quote (props.functions.ts): ask at or above bid, ask above 0, width at most 0.10. */
export const MAX_WIDTH = 0.1;
export const DECIDE_AT_UNITS = 1500;
export const VOID_UNDER = 600;
/** "after 2027 regular-season week 8". */
export const DECIDE_BY = afterWeek(2027, 8);

const STAT_WORDS: Array<[RegExp, Stat]> = [
  [/^Total Rushing Yards$/i, "rush"],
  [/^Total Receiving Yards$/i, "recyds"],
  [/^Total Receptions$/i, "rec"],
];

export type BookProp = { player: string; team: string; stat: Stat; line: number; overDec: number; underDec: number; overAmerican: string; underAmerican: string };
export type BovNflEvent = { link: string; start: string; description: string };

/** Upcoming (not live) NFL games in Bovada's football/nfl list answer. */
export function parseNflList(body: unknown): BovNflEvent[] {
  const out: BovNflEvent[] = [];
  if (!Array.isArray(body)) return out;
  for (const group of body) {
    for (const e of Array.isArray(group?.events) ? group.events : []) {
      const start = Number(e?.startTime);
      if (e?.type !== "GAMEEVENT" || e?.live === true || typeof e?.link !== "string" || !Number.isFinite(start)) continue;
      out.push({ link: e.link, start: new Date(start).toISOString(), description: String(e.description ?? "") });
    }
  }
  return out;
}

const decimalOf = (price: Record<string, unknown> | undefined): number | null => {
  const d = Number(price?.decimal);
  if (Number.isFinite(d) && d > 1) return d;
  const a = String(price?.american ?? "").trim().toUpperCase();
  const n = a === "EVEN" ? 100 : Number(a);
  // formulas2 (formulas1 L7): American odds are +100 or more, or -100 or less (EVEN is +100); between them is no price.
  if (!Number.isFinite(n) || Math.abs(n) < 100) return null;
  return n > 0 ? 1 + n / 100 : 1 + 100 / -n;
};

/**
 * The full-game player over/unders for rushing yards, receiving yards and receptions in one Bovada event answer.
 * Quarter lines, alternate ladders ("40+ Rushing Yards", one-sided), longest-play and combined markets are left out.
 * A player listed twice for one stat with different prices is ambiguous and dropped.
 */
export function parseBookProps(body: unknown): BookProp[] {
  const found = new Map<string, BookProp | null>();
  const groups = Array.isArray(body) ? body : [];
  for (const group of groups) {
    for (const e of Array.isArray(group?.events) ? group.events : []) {
      for (const dg of Array.isArray(e?.displayGroups) ? e.displayGroups : []) {
        for (const m of Array.isArray(dg?.markets) ? dg.markets : []) {
          if (m?.key !== "2W-OU" || m?.status !== "O") continue;
          if (String(m?.period?.description ?? "") !== "Game" || m?.period?.live === true) continue;
          const match = String(m?.description ?? "").match(/^(.+?)\s+-\s+(.+?)\s+\(([A-Z]{2,4})\)\s*$/);
          if (!match) continue;
          const stat = STAT_WORDS.find(([re]) => re.test(match[1].trim()))?.[1];
          if (!stat) continue;
          const outs = Array.isArray(m?.outcomes) ? m.outcomes : [];
          const over = outs.find((o: Record<string, unknown>) => o?.type === "O" && o?.status === "O");
          const under = outs.find((o: Record<string, unknown>) => o?.type === "U" && o?.status === "O");
          if (!over || !under || outs.length !== 2) continue;
          const lo = Number(over.price?.handicap);
          const lu = Number(under.price?.handicap);
          const od = decimalOf(over.price);
          const ud = decimalOf(under.price);
          if (!Number.isFinite(lo) || lo !== lu || od == null || ud == null) continue;
          const prop: BookProp = { player: match[2].trim(), team: match[3], stat, line: lo, overDec: od, underDec: ud, overAmerican: String(over.price?.american ?? ""), underAmerican: String(under.price?.american ?? "") };
          const key = `${stat}|${nameKey(prop.player)}`;
          if (found.has(key)) {
            const was = found.get(key);
            if (!was || was.line !== prop.line || was.overDec !== prop.overDec || was.underDec !== prop.underDec) found.set(key, null);
            continue;
          }
          found.set(key, prop);
        }
      }
    }
  }
  return [...found.values()].filter((p): p is BookProp => p != null);
}

/**
 * Power-method margin removal for a two-way line: p_i = (1/o_i)^k with k solved so the two add up to 1. Null for an
 * odd book (no margin, or a margin above 20%), the same bounds bookmaker-lines.ts fairChances uses.
 */
export function powerTwoWay(decimals: [number, number]): { p: [number, number]; k: number; overround: number } | null {
  const inv = decimals.map((d) => 1 / d);
  const sum = inv[0] + inv[1];
  if (!inv.every((x) => Number.isFinite(x) && x > 0 && x < 1) || sum < 1 || sum > 1.2) return null;
  const f = (k: number) => Math.pow(inv[0], k) + Math.pow(inv[1], k) - 1;
  let lo = 0;
  let hi = 1;
  while (f(hi) > 0) {
    lo = hi;
    hi *= 2;
    if (hi > 1e6) return null;
  }
  for (let i = 0; i < 200 && hi - lo > 1e-12; i++) {
    const mid = (lo + hi) / 2;
    if (f(mid) > 0) lo = mid;
    else hi = mid;
  }
  const k = (lo + hi) / 2;
  const a = Math.pow(inv[0], k);
  const b = Math.pow(inv[1], k);
  return { p: [a / (a + b), b / (a + b)], k, overround: sum - 1 };
}

/** Same as odds.ts nameKey (copied so this file has no bundler imports): accents, suffixes and punctuation dropped. */
export function nameKey(name: string): string {
  return name
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/\b(mr|mrs|ms|dr|sen|rep|gov|president|jr|sr|ii|iii)\b\.?/g, " ")
    .replace(/[^a-z0-9 ]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** Reads "Jonathan Taylor: 155+" (the same rule as props.ts parseProp). */
export function parseRung(text: string | null | undefined): { name: string; threshold: number } | null {
  const match = String(text ?? "").match(/^(.+?):\s*(\d+(?:\.\d+)?)\+/);
  if (!match) return null;
  const threshold = Number(match[2]);
  return Number.isFinite(threshold) && threshold > 0 ? { name: match[1].trim(), threshold } : null;
}

export type KRung = { ticker: string; name: string; threshold: number; bid: number; ask: number };
export type KMarket = { ticker?: string; title?: string; yes_sub_title?: string; yes_bid_dollars?: string; yes_ask_dollars?: string; close_time?: string };

export function rungsOf(markets: KMarket[]): KRung[] {
  const out: KRung[] = [];
  for (const m of markets) {
    const r = parseRung(m.yes_sub_title ?? m.title);
    if (!r || !m.ticker) continue;
    out.push({ ticker: m.ticker, name: r.name, threshold: r.threshold, bid: Number(m.yes_bid_dollars), ask: Number(m.yes_ask_dollars) });
  }
  return out;
}

const usable = (r: { bid: number; ask: number }) => Number.isFinite(r.bid) && Number.isFinite(r.ask) && r.ask >= r.bid && r.ask > 0 && r.ask - r.bid <= MAX_WIDTH;

/** The near-even rung of one player's ladder: the usable quote whose middle is nearest one half (the lower rung on a tie). */
export function nearEvenRung(rungs: KRung[]): KRung | null {
  let best: KRung | null = null;
  for (const r of [...rungs].sort((a, b) => a.threshold - b.threshold)) {
    if (!usable(r)) continue;
    const d = Math.abs((r.bid + r.ask) / 2 - 0.5);
    if (!best || d < Math.abs((best.bid + best.ask) / 2 - 0.5)) best = r;
  }
  return best;
}

export type Pair = {
  playerKey: string;
  player: string;
  team: string;
  stat: Stat;
  ticker: string;
  threshold: number;
  bid: number;
  ask: number;
  crowd: number;
  bookLine: number;
  overDec: number;
  underDec: number;
  overAmerican: string;
  underAmerican: string;
  book: number;
  k: number;
  overround: number;
};

export type PairTally = { players: number; paired: number; noExactMatch: number; wideDrops: number; oddBook: number };

/**
 * For one stat of one game: every Kalshi player's near-even rung, paired with the book's line for the same player
 * and stat only when that line is exactly the rung minus one half. Counts what could not be paired, and why.
 */
export function pairStat(stat: Stat, rungs: KRung[], props: BookProp[]): { pairs: Pair[]; tally: PairTally } {
  const byPlayer = new Map<string, KRung[]>();
  for (const r of rungs) byPlayer.set(nameKey(r.name), [...(byPlayer.get(nameKey(r.name)) ?? []), r]);
  const book = new Map(props.filter((p) => p.stat === stat).map((p) => [nameKey(p.player), p]));
  const tally: PairTally = { players: byPlayer.size, paired: 0, noExactMatch: 0, wideDrops: 0, oddBook: 0 };
  const pairs: Pair[] = [];
  for (const [key, ladder] of byPlayer) {
    const rung = nearEvenRung(ladder);
    if (!rung) {
      tally.wideDrops += 1;
      continue;
    }
    const prop = book.get(key);
    if (!prop || prop.line !== rung.threshold - 0.5) {
      tally.noExactMatch += 1;
      continue;
    }
    const fair = powerTwoWay([prop.overDec, prop.underDec]);
    if (!fair) {
      tally.oddBook += 1;
      continue;
    }
    tally.paired += 1;
    pairs.push({ playerKey: key, player: rung.name, team: prop.team, stat, ticker: rung.ticker, threshold: rung.threshold, bid: rung.bid, ask: rung.ask, crowd: (rung.bid + rung.ask) / 2, bookLine: prop.line, overDec: prop.overDec, underDec: prop.underDec, overAmerican: prop.overAmerican, underAmerican: prop.underAmerican, book: fair.p[0], k: fair.k, overround: fair.overround });
  }
  return { pairs, tally };
}

// ---- Matching a Bovada game to the schedule and to Kalshi's event ----

/** The exchange and the scoreboard spell a few teams differently (as props.functions.ts). */
const SPELLINGS: Record<string, string[]> = { JAX: ["JAC", "JAX"], JAC: ["JAC", "JAX"], WSH: ["WAS", "WSH"], WAS: ["WAS", "WSH"], LAR: ["LA", "LAR"], LA: ["LA", "LAR"], LV: ["LV", "LVR"], LVR: ["LV", "LVR"] };
export const spellings = (abbr: string) => SPELLINGS[abbr] ?? [abbr];
const sameTeam = (a: string, b: string) => spellings(a).includes(b) || spellings(b).includes(a);

export type ScheduleGame = { away: string; home: string; when: string };

/** The schedule's game for a Bovada event: kickoff within 15 minutes and the teams Bovada names on its prop markets. */
export function scheduleGameOf(event: BovNflEvent, teams: string[], games: ScheduleGame[]): ScheduleGame | null {
  const t = Date.parse(event.start);
  const hits = games.filter((g) => Math.abs(Date.parse(g.when) - t) <= 15 * 60_000 && teams.length > 0 && teams.every((x) => sameTeam(x, g.away) || sameTeam(x, g.home)));
  return hits.length === 1 ? hits[0] : null;
}

/** Kalshi's event ticker for a stat's series and a game: the date (one day either side allowed) and away+home, in any spelling. */
export function kalshiEventFor(eventTickers: string[], series: string, game: ScheduleGame): string | null {
  const day = Date.parse(`${easternDay(game.when)}T00:00:00Z`);
  const hits = eventTickers.filter((tk) => {
    if (!tk.startsWith(`${series}-`)) return false;
    const m = tk.match(/-(\d{2})(JAN|FEB|MAR|APR|MAY|JUN|JUL|AUG|SEP|OCT|NOV|DEC)(\d{2})([A-Z]+)$/);
    if (!m) return false;
    const month = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"].indexOf(m[2]);
    const d = Date.UTC(2000 + Number(m[1]), month, Number(m[3]));
    if (Math.abs(d - day) > 86400000) return false;
    return spellings(game.away).some((a) => spellings(game.home).some((h) => m[4] === `${a}${h}`));
  });
  return hits.length === 1 ? hits[0] : null;
}

/** The game part of an event ticker ("KXNFLRSHYDS-26DEC03KCLA" -> "26DEC03KCLA"): the cluster shared by the three stats. */
export const gameKeyOf = (eventTicker: string) => eventTicker.replace(/^[A-Z0-9]+-/, "");

/** The capture slot: the run's time floored to ten minutes, so a repeat run in the same ten minutes adds nothing. */
export const slotOf = (now: number) => new Date(Math.floor(now / 600_000) * 600_000).toISOString().slice(0, 16);

// ---- Scoring and the decision ----

/** One unit as the export gives it: the last pair written at least two hours before kickoff, with the exchange's settlement. */
export type BookUnit = {
  subject: string;
  game: string;
  stat: Stat;
  player: string;
  pos: string | null;
  week: number;
  season: number;
  kickoff: string;
  hoursBefore: number;
  crowd: number;
  book: number;
  /** "yes" or "no" once the exchange has settled it; anything else is not scored. */
  result: string | null;
};

export type BookDecision = {
  registerId: string;
  verdict: "running" | "void" | "passed" | "did not pass";
  decided: boolean;
  reason: string;
  units: number;
  scoredUnits: number;
  rule: RuleResult | null;
  placeboNull: ReturnType<typeof simulatedNull> | null;
  placeboShuffle: ReturnType<typeof shuffledPlacebo> | null;
};

/**
 * The registered decision. Settled units are taken in kickoff order. The entry is decided once, at the 1,500th
 * settled unit (the first 1,500 are scored) or after 2027 regular-season week 8, whichever comes first; VOID if fewer
 * than 600 by then. Each placebo may pass in at most 5% of its 200 runs; if either passes more often the pipeline
 * favours the book mechanically and the entry is VOID. Until then it is running.
 */
export function decideBook(units: BookUnit[], now: number): BookDecision {
  const settled = units.filter((u) => u.result === "yes" || u.result === "no").sort((a, b) => a.kickoff.localeCompare(b.kickoff) || a.subject.localeCompare(b.subject));
  const base = { registerId: REGISTER_ID, units: units.length, scoredUnits: 0, rule: null, placeboNull: null, placeboShuffle: null };
  const reached = settled.length >= DECIDE_AT_UNITS;
  if (!reached && now < DECIDE_BY) return { ...base, verdict: "running", decided: false, reason: `${settled.length} of ${DECIDE_AT_UNITS} settled units so far; decided at ${DECIDE_AT_UNITS} or after 2027 regular-season week 8.` };
  const taken = reached ? settled.slice(0, DECIDE_AT_UNITS) : settled;
  if (taken.length < VOID_UNDER) return { ...base, verdict: "void", decided: true, scoredUnits: taken.length, reason: `Only ${taken.length} settled units by the deadline (fewer than ${VOID_UNDER}).` };
  const scored: Array<ScoreUnit & { group: string }> = taken.map((u) => ({ game: u.game, stat: u.stat, yes: u.result === "yes", crowd: u.crowd, challenger: u.book, group: `${u.stat}|${u.pos ?? "?"}|${u.season}-${u.week}` }));
  const rule = passRule(scored);
  const placeboNull = simulatedNull(scored, 200);
  const placeboShuffle = shuffledPlacebo(scored.filter((u) => !u.group.includes("|?|")), 200);
  if (!placeboNull.ok || !placeboShuffle.ok) return { ...base, verdict: "void", decided: true, scoredUnits: taken.length, rule, placeboNull, placeboShuffle, reason: "A placebo passed in more than 5% of its runs, so the method itself favours the book." };
  return { ...base, verdict: rule.pass ? "passed" : "did not pass", decided: true, scoredUnits: taken.length, rule, placeboNull, placeboShuffle, reason: rule.pass ? "Every part of the pass rule held." : "The pass rule did not hold." };
}

/** Season and week of a kickoff, by the US Eastern date. */
export const weekOfKickoff = (kickoff: string) => nflWeekOf(easternDay(kickoff));
