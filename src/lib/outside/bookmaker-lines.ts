// Bovada (bovada.lv, no key): one sportsbook's current lines, read from the public JSON its own odds pages load
// (/services/sports/event/coupon/events/A/description/<sport>). Its robots.txt disallows nothing. For a question on
// who wins one fight or match in a sport ESPN's odds do not cover (UFC and other MMA, boxing, cricket, esports, and
// soccer outside the European domestic leagues that soccer-odds.ts reads: club competitions such as the Champions
// League, and leagues in the Americas, Asia and Africa), the moneyline is turned into a chance with the bookmaker's
// margin taken out.
//
// Every read says it is one bookmaker's current line read from its public page data. Each sport's list is one
// request, kept for ten minutes (the cache time Bovada's own answer states); a question needs at most two.
//
// Checked 2026-12-02: the tennis list answered empty (the tour is in its off-season), so tennis is not read here or
// anywhere yet; golf and rugby were not checked. NFL, NBA, MLB, NHL and college football are left to espn.ts.
import { politeFetch } from "../polite-fetch.ts";
import { startFits } from "../game-start.ts";
import type { OutsideQuestion, OutsideRead, OutsideReader } from "./types.ts";
import { americanToChance, easternDate, gameDateInText } from "./espn.ts";
import { normName } from "./basketball-model.ts";
import { matchSoccerQuestion, normTeam, type SoccerPick } from "./soccer-odds.ts";

export const BOVADA = "https://www.bovada.lv";
const COUPON = `${BOVADA}/services/sports/event/coupon/events/A/description`;
const QUERY = "?marketFilterId=def&preMatchOnly=true&lang=en";
/** No chance this close to the start: the line can still jump on late news, and the question may be about to shut. */
export const START_GUARD_MS = 3600_000;

export type Side = { name: string; type: "H" | "A" | "D"; decimal: number; american: string };
export type Line = { kind: "2way" | "3way"; market: string; period: string; sides: Side[] };
/** `competition` is the innermost name of Bovada's path ("ODI's", "DreamLeague S30"); `path` is the whole path, innermost first ("DreamLeague S30 / Dota 2 / Esports"), which names an esports event's game. */
export type BovEvent = { id: string; description: string; start: string; live: boolean; link: string; competition: string; path: string; competitors: string[]; line2: Line | null; line3: Line | null; /** Bovada lists a three-way (draw) market for the event, open or not. */ threeWay: boolean };

/** Decimal odds from one Bovada price: its decimal figure, or else its American one. Null when neither reads. */
export function decimalOf(price: unknown): number | null {
  if (!price || typeof price !== "object") return null;
  const p = price as Record<string, unknown>;
  const d = Number(p.decimal);
  if (Number.isFinite(d) && d > 1) return d;
  const c = americanToChance(p.american as string | undefined);
  return c != null && c > 0 && c < 1 ? 1 / c : null;
}

function lineOf(m: Record<string, unknown>, kind: "2way" | "3way"): Line | null {
  const period = (m.period ?? {}) as Record<string, unknown>;
  if (m.status !== "O" || period.main !== true || period.live === true) return null;
  const outcomes = Array.isArray(m.outcomes) ? (m.outcomes as Array<Record<string, unknown>>) : [];
  const sides: Side[] = [];
  for (const o of outcomes) {
    const type = o.type;
    const decimal = decimalOf(o.price);
    if (o.status !== "O" || (type !== "H" && type !== "A" && type !== "D") || decimal == null) return null;
    const price = o.price as Record<string, unknown>;
    // A moneyline has no handicap; a price with one is a spread in disguise.
    if (price.handicap != null && price.handicap !== "") return null;
    sides.push({ name: String(o.description ?? ""), type, decimal, american: String(price.american ?? "") });
  }
  const types = sides.map((s) => s.type).sort().join("");
  if (kind === "2way" ? types !== "AH" : types !== "ADH") return null;
  return { kind, market: String(m.description ?? ""), period: String(period.description ?? ""), sides };
}

/**
 * Every upcoming event in one Bovada coupon answer, with its main full-event winner line: "2W-12" (two sides, e.g.
 * "Fight Winner", "Moneyline") and "3W-1X2" (home, draw, away, e.g. soccer's "3-Way Moneyline" over regulation time).
 * Spreads, totals, props and live events are left out. An odd shape gives an empty list.
 */
export function parseCoupon(body: unknown): BovEvent[] {
  const out: BovEvent[] = [];
  if (!Array.isArray(body)) return out;
  for (const group of body) {
    try {
      const path = Array.isArray(group?.path) ? group.path : [];
      const competition = String(path[0]?.description ?? "");
      const pathText = path.map((p: { description?: unknown }) => String(p?.description ?? "")).join(" / ");
      for (const e of Array.isArray(group?.events) ? group.events : []) {
        const competitors = Array.isArray(e?.competitors) ? e.competitors.map((c: { name?: unknown }) => String(c?.name ?? "")) : [];
        const start = Number(e?.startTime);
        if (e?.type !== "GAMEEVENT" || competitors.length !== 2 || !Number.isFinite(start) || typeof e?.link !== "string") continue;
        let line2: Line | null = null;
        let line3: Line | null = null;
        let threeWay = false;
        for (const g of Array.isArray(e.displayGroups) ? e.displayGroups : []) {
          for (const m of Array.isArray(g?.markets) ? g.markets : []) {
            if (m?.key === "2W-12" && !line2) line2 = lineOf(m, "2way");
            if (m?.key === "3W-1X2" && !line3) line3 = lineOf(m, "3way");
            if (/^3W/.test(String(m?.key ?? ""))) threeWay = true;
          }
        }
        if (!line2 && !line3) continue;
        out.push({ id: String(e.id ?? ""), description: String(e.description ?? ""), start: new Date(start).toISOString(), live: e.live === true, link: e.link, competition, path: pathText, competitors, line2, line3, threeWay });
      }
    } catch {
      /* a malformed group is skipped */
    }
  }
  return out;
}

/** Decimal odds as chances with the margin removed: 1 ÷ odds each, scaled to add up to 1. Null for an odd book (no margin, or above 20%). */
export function fairChances(decimals: number[]): { chances: number[]; overround: number } | null {
  const inv = decimals.map((d) => 1 / d);
  const sum = inv.reduce((a, b) => a + b, 0);
  if (!inv.every((x) => Number.isFinite(x) && x > 0) || sum < 1 || sum > 1.2) return null;
  return { chances: inv.map((x) => x / sum), overround: sum - 1 };
}

// ---- Which sport a question is, and which lists to read ----

export type Sport = "fight" | "cricket" | "esports" | "soccer";
export type Route = { sport: Sport; paths: string[] };

const SOCCER_REGIONS: Array<[RegExp, string]> = [
  [/champions league|europa league|conference league|libertadores|sudamericana|concacaf|caf champions|club world cup|afc champions|leagues cup/i, "soccer/international-club"],
  [/\bMLS\b|major league soccer|liga mx|canadian premier league/i, "soccer/north-america"],
  [/brasileir|campeonato brasileiro|copa do brasil|argentin|liga profesional|chilean primera|primera division de chile|colombia|ecuador|paraguay|peru|uruguay|bolivia/i, "soccer/south-america"],
  [/j1 league|j\.? ?league|j2 league|k league|saudi pro|saudi professional|roshn|a-league|qatar stars|uae pro|chinese super league|indian super league/i, "soccer/asia"],
  [/egyptian premier|egypt premier|premier soccer league|botola/i, "soccer/africa"],
];

/** Which of Bovada's lists can hold a question's event, from the question's own words. Null when not a sport read here. */
export function routeOf(q: OutsideQuestion): Route | null {
  const title = q.title ?? "";
  const rules = q.rules ?? "";
  const text = `${title}\n${rules}\n${q.category ?? ""}`;
  // The US leagues ESPN's reader covers, and tennis (no list in the off-season): never read here.
  if (/\b(NFL|NBA|WNBA|MLB|NHL|NCAA|college|tennis|ATP|WTA|golf|PGA|rugby|F1|formula 1|NASCAR)\b/i.test(text)) return null;
  if (/\bfight\b|\bbout\b/i.test(text) && /declared the winner of the (?:fight|bout)|\b(?:UFC|MMA|boxing)\b/i.test(text)) {
    if (/\bUFC\b|\bMMA\b|PFL|Oktagon|KSW|ONE Championship|Bellator/i.test(text)) return { sport: "fight", paths: ["ufc-mma"] };
    if (/\bboxing\b/i.test(text)) return { sport: "fight", paths: ["boxing"] };
    return { sport: "fight", paths: ["ufc-mma", "boxing"] };
  }
  if (/\bcricket\b|\bT20|\bODIs?\b|test match|sheffield shield|big bash|\bIPL\b|international league t20/i.test(text)) return { sport: "cricket", paths: ["cricket"] };
  if (/counter-strike|\bCS2\b|\bdota\b|valorant|league of legends|call of duty|rainbow six|\besports\b/i.test(text)) return { sport: "esports", paths: ["esports"] };
  if (/\bsoccer\b|\bfootball\b|\bgame between\b|\bmatch between\b/i.test(`${rules}\n${q.category ?? ""}`) || /sport|soccer/i.test(q.category ?? "")) {
    for (const [re, path] of SOCCER_REGIONS) if (re.test(`${title}\n${rules}`)) return { sport: "soccer", paths: [path] };
  }
  return null;
}

// ---- Two-sided events: who wins one fight, cricket match or esports series ----

/** Anything but who wins the whole fight, match or series (title words outside brackets). */
const NOT_A_WINNER = /spread|handicap|\btotal\b|over\/under|\bo\/u\b|\bover\b|\bunder\b|\bmaps?\b|\bgame \d|\bround|method|\bKO\b|\bTKO\b|knock ?out|submission|decision|distance|first blood|\bkills?\b|\btoss\b|top (?:batter|bowler|batsman)|\bsixes\b|\bruns\b|\binnings\b|\bhalf\b|\bprops?\b|exact|correct score|\bby \d|champion|tournament winner|\bwinner\b\s*$|advance|qualif|fight next|\bdraw\b|\btie\b|most |\bscore\b/i;
const RULES_NOT_WINNER = /\bby (?:KO|TKO|knock ?out|submission|decision|unanimous|split)\b|go(?:es)? the distance|\bin round\b|total rounds|method of victory|\bmap \d|first map|map handicap|\bspread\b|over\/under|total (?:kills|maps|runs|rounds)|first innings/i;
/** Women's and youth events share names with the senior men's ones. */
const WOMEN = /\bwomen|\bwomen's\b|\(W\)|\bW\b/i;
const YOUTH = /\bU-?\d\d\b|\bunder[- ]\d\d\b|\bjunior\b|\bacademy\b|\byouth\b/i;

/**
 * The two sides a title names: every "A vs B" segment of it (between ": " and before " - " or a bracket) must name
 * the same pair. Null otherwise.
 */
export function titlePair(title: string): [string, string] | null {
  const plain = (title ?? "").replace(/\s*\([^()]*\)/g, " ").replace(/\?+\s*$/, "");
  const pairs: Array<[string, string]> = [];
  for (const seg0 of plain.split(/:\s+/)) {
    const seg = seg0.replace(/\s+-\s+.*$/, "").trim();
    const parts = seg.split(/\s+(?:vs\.?|v\.?)\s+/i);
    if (parts.length === 1) continue;
    if (parts.length !== 2 || !parts[0].trim() || !parts[1].trim()) return null;
    pairs.push([parts[0].trim(), parts[1].trim()]);
  }
  if (!pairs.length) return null;
  const key = (p: [string, string]) => [normName(p[0]), normName(p[1])].sort().join("|");
  return pairs.every((p) => key(p) === key(pairs[0])) ? pairs[0] : null;
}

/** A team or player name with its women's or youth marker dropped, for comparing: "Perth Scorchers W" → "perth scorchers". */
export function plainName(s: string): string {
  return normName(s).split(" ").filter((w, i, all) => !(i === all.length - 1 && (w === "w" || w === "women")) && !["esports", "gaming", "team", "club", "fc", "cc", "the"].includes(w)).join(" ");
}

/**
 * How well a name on the exchange fits a name on Bovada. Fighters: "full" when the whole name agrees, "surname" when
 * only the last word does (three letters or more). Teams: "full" when the plain names agree, "near" when one is the
 * other plus one trailing word ("New South Wales Blues" and "New South Wales").
 */
export function fit(a: string, b: string, sport: Sport): "full" | "surname" | "near" | null {
  const x = plainName(a);
  const y = plainName(b);
  if (!x || !y) return null;
  if (x === y || x.replace(/ /g, "") === y.replace(/ /g, "")) return "full";
  const xs = x.split(" ");
  const ys = y.split(" ");
  if (sport === "fight") {
    const lx = xs[xs.length - 1];
    if (lx !== ys[ys.length - 1] || lx.length < 3) return null;
    // A surname alone fits; two first names must agree, or one be the short form of the other ("Shara" and
    // "Sharabutdin", "C" and "Charles"): "Tommy Fury" is not "Tyson Fury".
    if (xs.length === 1 || ys.length === 1) return "surname";
    return xs[0].startsWith(ys[0]) || ys[0].startsWith(xs[0]) ? "surname" : null;
  }
  const [short, long] = xs.length < ys.length ? [xs, ys] : [ys, xs];
  // The added word must be a nickname, not a marker of another side: an A team, a second XI, a youth or reserve side.
  const added = long[long.length - 1];
  if (added.length < 3 || /^(?:xi|iii|u\d\d|reserves?|academy|junior|youth|women|ladies|development)$/.test(added)) return null;
  return long.length === short.length + 1 && short.every((w, i) => long[i] === w) && short.join("").length >= 4 ? "near" : null;
}

/** Full names a fight question's rules give for its sides: 'resolve to "Fury" if Tyson Fury is officially declared the winner'. */
export function fullNamesInRules(rules: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const m of (rules ?? "").matchAll(/resolve to "([^"]+)" if ([^.,"]+?) is (?:officially )?declared the winner/gi)) out[normName(m[1])] = m[2].trim();
  return out;
}

/** A cricket match's format from a title or competition name: "t20", "odi", "test", or null when none is named. */
export function cricketFormat(s: string): "t20" | "odi" | "test" | null {
  return /\bT20/i.test(s) ? "t20" : /\bODI|one[- ]day/i.test(s) ? "odi" : /\btests?\b|test match/i.test(s) ? "test" : null;
}

/** Which esports game a text names, or null: the question's title and the event's Bovada path must name the same one. */
export function esportsGame(s: string): string | null {
  const t = s ?? "";
  const found = [
    /counter-?strike|\bCS2\b|\bCS:?GO\b/i.test(t) && "cs",
    /\bdota\b/i.test(t) && "dota",
    /valorant/i.test(t) && "valorant",
    /league of legends|\bLoL\b/i.test(t) && "lol",
    /call of duty|\bCoD\b/i.test(t) && "cod",
    /rainbow six|\bR6\b/i.test(t) && "r6",
    /overwatch/i.test(t) && "overwatch",
    /rocket league/i.test(t) && "rocket-league",
    /starcraft/i.test(t) && "starcraft",
  ].filter(Boolean) as string[];
  return found.length === 1 ? found[0] : null;
}
/** Cricket that can end in a draw (Tests and other first-class matches): a two-way line on it leaves the draw out. */
export const DRAWN_CRICKET = /\btests?\b|test match|first[- ]class|sheffield shield|county championship|ranji|plunket|quaid|duleep|\b(?:four|five|4|5)[- ]day/i;
/** An esports series over an even number of maps can end level. */
const EVEN_SERIES = /\bBO2\b|best[- ]of[- ](?:2|two)\b/i;

export type TwoWayPick = { label: string; sideIndex: number; price: number | null };
export type TwoWayMatch = { event: BovEvent; line: Line; picks: TwoWayPick[] };

/**
 * The one Bovada event a two-sided question is about, and which outcome is which side. Strict: the title's two sides
 * must fit the event's two competitors (fighters at least by surname and one of the two in full; teams in full or one
 * of them near), the women's and youth markers must agree, the date must be the one stated (US Eastern) or else the
 * start within three hours of the close, exactly one event may fit, and every outcome must name one side.
 */
export function matchTwoWay(q: OutsideQuestion, events: BovEvent[], sport: Exclude<Sport, "soccer">, now: number): TwoWayMatch | null {
  const title = q.title ?? "";
  const rules = q.rules ?? "";
  // Brackets (weight class, card, "BO3") and an esports tournament after " - " are not about the bet.
  // Polymarket names an esports series' main market "Match Winner": that segment says nothing beyond the pair.
  const core = title.replace(/\([^()]*\)/g, " ").split(/:\s+/).map((s) => s.replace(/\s+-\s+.*$/, "").trim()).filter((s) => !/^(?:match winner|moneyline)$/i.test(s)).join(": ");
  if (NOT_A_WINNER.test(core) || RULES_NOT_WINNER.test(rules)) return null;
  if (sport === "cricket" && DRAWN_CRICKET.test(title)) return null;
  if (sport === "esports" && EVEN_SERIES.test(`${title}\n${rules}`)) return null;
  const game = sport === "esports" ? esportsGame(`${title}\n${rules}`) : null;
  if (sport === "esports" && !game) return null;
  const pair = titlePair(title);
  if (!pair) return null;
  const full = sport === "fight" ? fullNamesInRules(rules) : {};
  const expand = (s: string) => full[normName(s)] ?? s;
  const sides: [string, string] = [expand(pair[0]), expand(pair[1])];
  const outcomes = q.outcomes ?? [];
  if (!outcomes.length || outcomes.length > 2) return null;
  const womenQ = WOMEN.test(title);
  const youthQ = YOUTH.test(title);
  const ref = q.closesAt ? easternDate(q.closesAt) : easternDate(now);
  const stated = gameDateInText(`${title}\n${rules}`, ref);
  const close = q.closesAt ? Date.parse(q.closesAt) : NaN;
  const hits: Array<{ event: BovEvent; order: [number, number] }> = [];
  for (const e of events) {
    // A three-way line beside the two-way one means the event can be drawn, and the two-way line is then a bet that
    // is refunded on a draw: not the same bet as a two-outcome question.
    if (!e.line2 || e.threeWay) continue;
    if (sport === "cricket" && DRAWN_CRICKET.test(e.path)) continue;
    if (sport === "esports" && esportsGame(e.path) !== game) continue;
    if (/\bW\b|women/i.test(e.competitors.join(" ")) !== womenQ || YOUTH.test(e.competitors.join(" ")) !== youthQ) continue;
    // A cricket series can hold a Test, one-day and T20 matches between the same two sides: the formats must agree where both are named.
    if (sport === "cricket") {
      const qf = cricketFormat(title);
      const ef = cricketFormat(e.competition);
      if (qf && ef && qf !== ef) continue;
    }
    const onDay = stated ? easternDate(e.start) === stated : false;
    const nearClose = Number.isFinite(close) && Math.abs(Date.parse(e.start) - close) <= 3 * 3600_000;
    if (!onDay && !nearClose) continue;
    if (q.start && !startFits(q.start, e.start)) continue;
    for (const order of [[0, 1], [1, 0]] as Array<[number, number]>) {
      const f1 = fit(sides[0], e.competitors[order[0]], sport);
      const f2 = fit(sides[1], e.competitors[order[1]], sport);
      if (!f1 || !f2) continue;
      if (sport === "fight" ? f1 === "full" || f2 === "full" : !(f1 === "near" && f2 === "near")) hits.push({ event: e, order });
    }
  }
  if (hits.length !== 1) return null;
  const { event } = hits[0];
  const line = event.line2 as Line;
  if (event.live || !(Date.parse(event.start) > now)) return null;
  // Each outcome must fit exactly one competitor, and the line's sides must be those two competitors.
  const lineIndex = (competitor: string) => line.sides.findIndex((s) => normName(s.name) === normName(competitor));
  if (lineIndex(event.competitors[0]) < 0 || lineIndex(event.competitors[1]) < 0) return null;
  const picks: TwoWayPick[] = [];
  for (const o of outcomes) {
    const label = expand(o.label ?? "");
    const fits = event.competitors.map((c) => fit(label, c, sport));
    const which = fits.flatMap((f, i) => (f ? [i] : []));
    if (which.length !== 1) return null;
    const sideIndex = lineIndex(event.competitors[which[0]]);
    if (picks.some((p) => p.sideIndex === sideIndex)) return null;
    picks.push({ label: o.label, sideIndex, price: typeof o.price === "number" && Number.isFinite(o.price) ? o.price : null });
  }
  return { event, line, picks };
}

// ---- The reads ----

const pct = (x: number) => `${(x * 100).toFixed(1).replace(/\.0$/, "")}%`;
const venueName = (v: string) => (/kalshi/i.test(v) ? "Kalshi" : /polymarket/i.test(v) ? "Polymarket" : v || "the exchange");
const shown = (label: string) => label.replace(/\s*\(.*\)\s*$/, "");
const SPORT_WORDS: Record<Sport, string> = { fight: "fight", cricket: "match", esports: "series", soccer: "match" };
export const METHOD = "Bovada's decimal odds for each side (from its public page data) were turned into chances (1 ÷ odds), then scaled to add up to 100% to remove the bookmaker's margin.";

function gap(label: string, chance: number, price: number | null, venue: string): string {
  if (price == null) return `${shown(label)}: Bovada ${pct(chance)}, no price on ${venueName(venue)}`;
  const diff = Math.round((price - chance) * 1000) / 10;
  const how = Math.abs(diff) < 0.5 ? "about the same" : `${Math.abs(diff)} ${Math.abs(diff) === 1 ? "point" : "points"} ${diff > 0 ? "higher" : "lower"}`;
  return `${shown(label)}: Bovada ${pct(chance)}, ${venueName(venue)} ${Math.round(price * 1000) / 10}¢ (${how})`;
}

/** The reads for one matched event: one per outcome named, each with its chance unless the start is under an hour away. */
export function buildLineReads(args: { q: OutsideQuestion; event: BovEvent; line: Line; picks: Array<{ label: string; sideIndex: number; price: number | null }>; sport: Sport; fetchedAt: number; now: number }): OutsideRead[] {
  const { q, event, line, picks, sport, fetchedAt, now } = args;
  const fair = fairChances(line.sides.map((s) => s.decimal));
  if (!fair) return [];
  const early = Date.parse(event.start) - now >= START_GUARD_MS;
  const value = line.sides.map((s, i) => `${s.type === "D" ? "Draw" : s.name} ${pct(fair.chances[i])} (${s.american})`).join(", ");
  const gaps = picks.map((p) => gap(p.label, fair.chances[p.sideIndex], p.price, q.venue)).join("; ");
  const rule =
    sport === "fight" ? " Bets on the winner are refunded on a draw or no contest, as most exchange fight questions are settled at 50-50 or voided." :
    sport === "soccer" ? " The three-way line is the result after 90 minutes plus stoppage time." :
    sport === "esports" ? " The line is on the whole series, not a single map." : "";
  const detail =
    `One bookmaker's current line, read from the public data behind Bovada's own odds page for ${event.competition ? `${event.competition}: ` : ""}${event.description}, starting ${event.start.slice(0, 16).replace("T", " ")} UTC. ` +
    `The moneyline is what the bookmaker pays on each side; with its built-in margin (${pct(fair.overround)} here) taken out it reads as a chance. Against the exchange: ${gaps}.${rule} ` +
    `It is one bookmaker's view, not a consensus, and it moves until the start.${early ? "" : " No chance is set: the start is under an hour away."}`;
  return picks.map((p) => {
    const read: OutsideRead = {
      id: "bovada-moneyline",
      source: "Bovada (one sportsbook's public odds)",
      url: `${BOVADA}/sports${event.link}`,
      label: `Bookmaker's chance: ${line.sides[p.sideIndex].type === "D" ? "a draw" : `${shown(p.label)} wins`} (${event.description})`,
      value,
      detail,
      asOf: new Date(fetchedAt).toISOString(),
    };
    if (early) {
      read.chance = fair.chances[p.sideIndex];
      read.chanceFor = p.label;
      read.method = METHOD;
      read.startsAt = event.start;
    }
    return read;
  });
}

// ---- Fetching ----

const HEADERS = { "User-Agent": "PulseDesk/1.0", Accept: "application/json" };
const KEEP_MS = 10 * 60_000;
const cache = new Map<string, { at: number; events: BovEvent[] }>();

/** kpm166: the lists this process holds, by path. Asks nothing. */
export const heldCoupons = (): Array<{ path: string; at: number; events: BovEvent[] }> => [...cache].map(([path, k]) => ({ path, ...k }));

/** One sport's list, read at most once every ten minutes. Never throws: a failure gives an empty list (not kept). */
export async function loadCoupon(path: string, now: number): Promise<{ events: BovEvent[]; at: number }> {
  const kept = cache.get(path);
  if (kept && now - kept.at < KEEP_MS) return kept;
  try {
    const res = await politeFetch(`${COUPON}/${path}${QUERY}`, { headers: HEADERS, signal: AbortSignal.timeout(8000) });
    if (res.status !== 200 || !/json/i.test(res.headers.get("content-type") ?? "")) return { events: [], at: now };
    const body = await res.json();
    const events = parseCoupon(body);
    // A list with no events (a sport out of season) is kept too, so that it is not asked for again on every question.
    if (Array.isArray(body)) cache.set(path, { at: now, events });
    return { events, at: now };
  } catch {
    return { events: [], at: now };
  }
}

/** Every comparable form of a Bovada club name (Bovada writes clubs in full: "Viking FK", "Kashima Antlers"). */
export const bovadaForms = (name: string) => [normTeam(name)].filter(Boolean);

export const bookmakerLinesReader: OutsideReader = async (question, now) => {
  try {
    const route = routeOf(question);
    if (!route) return [];
    if (route.sport === "soccer") {
      const { events, at } = await loadCoupon(route.paths[0], now);
      const fixtures = events.filter((e) => e.line3 && e.line3.period === "Regulation Time" && !e.live).map((e) => {
        const line = e.line3 as Line;
        const home = line.sides.find((s) => s.type === "H")?.name ?? "";
        const away = line.sides.find((s) => s.type === "A")?.name ?? "";
        return { id: e.id, kickoff: e.start, home, away, e, line };
      });
      const hit = matchSoccerQuestion(question, fixtures, now, bovadaForms);
      if (!hit) return [];
      const idx = (side: SoccerPick["side"]) => hit.fixture.line.sides.findIndex((s) => s.type === (side === "home" ? "H" : side === "away" ? "A" : "D"));
      const picks = hit.picks.map((p) => ({ label: p.label, sideIndex: idx(p.side), price: p.price }));
      if (picks.some((p) => p.sideIndex < 0)) return [];
      return buildLineReads({ q: question, event: hit.fixture.e, line: hit.fixture.line, picks, sport: "soccer", fetchedAt: at, now });
    }
    const lists: Array<{ events: BovEvent[]; at: number }> = [];
    for (const path of route.paths.slice(0, 2)) lists.push(await loadCoupon(path, now));
    const events = lists.flatMap((l) => l.events);
    const hit = matchTwoWay(question, events, route.sport, now);
    if (!hit) return [];
    const at = Math.min(...lists.map((l) => l.at));
    return buildLineReads({ q: question, event: hit.event, line: hit.line, picks: hit.picks, sport: route.sport, fetchedAt: at, now });
  } catch {
    return [];
  }
};

export default bookmakerLinesReader;
