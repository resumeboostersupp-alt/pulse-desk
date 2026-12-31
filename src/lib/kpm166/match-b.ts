// kpm166, second program: the game and the side from what the exchange files the question under. On Kalshi the ticker: league,
// New York day and time, and the two team codes (algo27's keys, algo28's codes). On Polymarket the game's own start time and the
// team its rule pays on. Team names are read by the site's older matchers, never by match-a.ts. Pure.
import { namesFor, type Codes, type Names } from "../algo28/lists.ts";
import { teamsFor } from "../bet-media/teams.ts";
import { gameStartOf } from "../game-day.ts";
import { gameKeys, tickerDate } from "../game-start.ts";
import { RULES_NOT_90 } from "../outside/soccer-odds.ts";
import { easternDay } from "../sports-slate.ts";
import { RULE } from "./ids.ts";
import type { GameLine, Sport } from "./lines.ts";
import type { GameQ, Said, Side } from "./question.ts";

/** The sport of a Kalshi league whose ticker carries only the day; a ticker with a time needs none. */
const LEAGUE_SPORT: Array<[RegExp, Sport]> = [
  [/^(?:NCAAMB|NBA|WNBA|NCAAWB)$/, "basketball"], [/^(?:NFL|NCAAF)$/, "football"], [/^(?:NHL|AHL|KHL|SHL|DEL|LIIGA|NLA|LIGMAG)$/, "hockey"], [/^MLB$/, "baseball"],
  [/^(?:EPL|EFL|ENGNL|LALIGA|BUNDESLIGA|SERIEA|SERIEB|LIGUE|MLS|LIGAMX|UCL|UEL|UECL|SCOTTISH|SCO|SAUDIPL|LIGAPORTUGAL|EREDIVISIE|BELGIANPL|SUPERLIG|SLGREECE|UAEPL|ALEAGUE|JLEAGUE|KLEAGUE|BOTOLA|ISRPL|ISRNL|HKPL|THAIL|MYSL|TACAPORT|BRASILEIRO|ARGENTINA)/, "soccer"],
];
/** Letters at the end of a league's name, or in it, that make it the women's. */
const womens = (league: string) => /^(?:NCAAWB|WNBA|WT20)|(?:LEAGUE|UCL|UWCL|SL|PL)W$|WOMEN/.test(league);
const computer = (league: string) => /^E(?:SOCCER|BASKETBALL|FOOTBALL|SPORTS|HOCKEY)/.test(league);
const reserve = (s: string) => /\bU-?\d\d\b|\s(?:B|II|III)$|\breserves?\b/i.test(s.trim());

/** The team codes in a title's brackets, "(PHI vs PHX (Dec 30))", in the order of the two names before them. */
function bracketCodes(event: string): Map<string, string> {
  const m = /^(?:[^:]*:\s+)?(.+?) vs (.+?)(?::[^()]*)? \(([A-Z0-9]+) vs ([A-Z0-9]+) \(/.exec(event);
  return new Map(m ? [[m[3], m[1]], [m[4], m[2]]] : []);
}
const kept = new Map<string, [string | null, string | null]>();
/** Which of a line's two teams each of two names is: one each, or null. */
function pair(l: GameLine, one: string, two: string): [Side, Side] | null {
  if ([l.home, l.away, one, two].some(reserve)) return null;
  const key = [l.names, l.league ?? l.sport, l.home, l.away, one, two].join("~");
  let got = kept.get(key);
  if (!got) {
    if (l.names === "pro") {
      const of = (n: string) => { const t = teamsFor(n).filter((x) => x.league === l.league); return t.length === 1 ? t[0].abbr : null; };
      const [h, a, x, y] = [of(l.home), of(l.away), of(one), of(two)];
      got = [x && x === h ? "home" : x && x === a ? "away" : null, y && y === h ? "home" : y && y === a ? "away" : null];
    } else {
      const by = namesFor(l.names as Names, [l.home, l.away], [one, two]);
      const of = (n: string) => (by.get(l.home) === n ? "home" : by.get(l.away) === n ? "away" : null);
      got = [of(one), of(two)];
    }
    if (kept.size > 50_000) kept.clear();
    kept.set(key, got);
  }
  return got[0] && got[1] && got[0] !== got[1] ? (got as [Side, Side]) : null;
}
const days = new Map<string, string>();
const dayOf = (start: string): string => days.get(start) ?? (days.size > 20_000 ? days.clear() : null, days.set(start, tickerDate(easternDay(Date.parse(start)))).get(start)!);
const one = (hits: Array<{ line: number; side: Side }>): Said => (hits.length === 1 ? hits[0] : { unsure: hits.length ? "two games fit" : "on none of the lists" });

function kalshi(q: GameQ, lines: readonly GameLine[], codes: ReadonlyMap<string, Codes>): Said {
  const [series, , code] = q.id.split("-"), k = gameKeys("kalshi", q.id);
  if (!k || !code || !/(?:GAME|MATCH|FIGHT)$/.test(series)) return { no: "not a game's winner series" };
  const cut = k.untimed.indexOf("|"), league = k.untimed.slice(0, cut), day = k.untimed.slice(cut + 1, cut + 8), both = k.untimed.slice(cut + 8);
  if (computer(league)) return { no: "a computer game" };
  const at = Date.parse(gameStartOf(q.id) ?? ""), sport = LEAGUE_SPORT.find(([re]) => re.test(league))?.[1] ?? null;
  if (!sport && !Number.isFinite(at)) return { unsure: "a league this program does not know" };
  const names = codes.get(league), said = bracketCodes(q.event), label = (c: string) => names?.get(c) ?? said.get(c) ?? null;
  // The two codes in the ticker: one way to cut it, with a name for each.
  const cuts: Array<[string, string]> = [];
  for (let i = 1; i < both.length; i += 1) { const x = both.slice(0, i), y = both.slice(i); if (label(x) && label(y)) cuts.push([x, y]); }
  if (cuts.length !== 1) return { unsure: "team codes not known" };
  const [[x, y]] = cuts, draw = code === "TIE";
  if (!draw && code !== x && code !== y) return { unsure: "the side is neither code" };
  return one(lines.flatMap((l, line) => {
    const t = Date.parse(l.start);
    if (dayOf(l.start) !== day || (Number.isFinite(at) && Math.abs(at - t) > RULE.startMin * 60_000)) return [];
    if ((sport && sport !== l.sport) || (l.league && l.league !== league) || womens(league) !== l.women || (draw && l.p[1] == null)) return [];
    if (l.sport === "soccer" && RULES_NOT_90.test((q.rule ?? "").replace(/\(does not include[^)]*\)?/, ""))) return [];
    const p = pair(l, label(x)!, label(y)!);
    return p ? [{ line, side: draw ? ("draw" as Side) : code === x ? p[0] : p[1] }] : [];
  }));
}

const PAYS = [
  /^This market will resolve to \\?"(.+?)\\?" if (?:the )?(.+?) (?:wins the (?:game|match|fight)|is the official winner of the (?:match|game))\b(?!\s+by\b)/,
  /^If (?:the )?(.+?) wins?, (?:the|this) market will resolve to \\?"/,
];
function polymarket(q: GameQ, lines: readonly GameLine[]): Said {
  const rule = (q.rule ?? "").trim(), m = PAYS[0].exec(rule) ?? PAYS[1].exec(rule), draw = /^If the match ends in a draw, this market will resolve to \\?"Y/.test(rule);
  if (!draw && !m) return { no: "the rule does not pay on a winner" };
  const names = /^(?:[^:]*:\s+)?([^:]+?) vs\.? ([^:]+?)$/.exec(q.event.trim());
  if (!names || /\s-\s/.test(q.event)) return { no: "no two sides in the title" };
  const paid = m?.[1] ?? "", x = names[1], y = names[2];
  if (!draw && paid !== x && paid !== y) return { unsure: "the rule names neither side" };
  const at = Date.parse(q.game ?? q.closes ?? "");
  return one(lines.flatMap((l, line) => {
    if (!(Math.abs(at - Date.parse(l.start)) <= RULE.startMin * 60_000) || (draw && l.p[1] == null) || /\(W\)|\bwomen/i.test(q.event) !== l.women) return [];
    const p = pair(l, x, y);
    return p ? [{ line, side: draw ? ("draw" as Side) : paid === x ? p[0] : p[1] }] : [];
  }));
}
export const matchB = (q: GameQ, lines: readonly GameLine[], codes: ReadonlyMap<string, Codes>): Said => (q.venue === "kalshi" ? kalshi(q, lines, codes) : polymarket(q, lines));
