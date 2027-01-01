// card12: the same game bet on both exchanges, and whether the two listings are ONE bet: same game, side and line, and the same
// answer in both stored rules when the game is moved or called off (and, in football, tied). A point that one rule does not say is never
// called the same. For a count only (twins.server.ts): nothing here is shown on a card. Pure.
import { teamsFor } from "../bet-media/teams.ts";
import { askedOf } from "../card2/games.ts";
import { schoolIn } from "../card2/schools.ts";
import { heldSentences, type HeldRule } from "../card20/rules.ts";
import type { GameQ } from "../kpm166/question.ts";
import { feeOf } from "../kpm157/card.ts";
import { RULE } from "../kpm157/kinds.ts";
import { namesOf } from "../plain/rule-points.ts";

export type Listing = { q: GameQ; other: string; bid: number | null; ask: number | null; feeRate: number | null; seenAt: string | null; held?: HeldRule };
export type Kind = "winner" | "spread" | "total";
/** `key`: one for a bet over both exchanges: the game, the side whose yes it is, and the line. */
export type Read = { key: string; game: string; league: string; kind: Kind; row: Listing };

const KALSHI = /^KX([A-Z]+?)(GAME|SPREAD|TOTAL)(?=-)/, HALF = /^\d+\.5$/;
/** One team in one spelling, whichever exchange names it. */
function teamIn(league: string, name: string): string | null {
  if (league.startsWith("NCAA")) return schoolIn(name);
  const t = teamsFor(name).filter((x) => x.league === league);
  return t.length === 1 ? t[0].abbr : null;
}
/** The listing as a question on who wins the same game, which card2's matcher can place, and what it asks in truth. */
function asWinner(r: Listing): { q: GameQ; kind: Kind; team: string | null; line: string } | null {
  const { q } = r;
  if (q.venue === "kalshi") {
    const m = KALSHI.exec(q.id);
    if (!m) return null;
    if (m[2] === "GAME") return { q, kind: "winner", team: q.outcome, line: "" };
    const event = q.event.replace(/: (?:Spread|Total(?: Points| Goals)?)(?= \()/, ""), first = /^(.+?) vs /.exec(event)?.[1] ?? "", id = q.id.replace(KALSHI, "KX$1GAME");
    if (m[2] === "TOTAL") { const line = /^over (\d+(?:\.\d+)?)\b/i.exec(q.outcome)?.[1]; return line && HALF.test(line) ? { q: { ...q, id, event, outcome: first }, kind: "total", team: null, line } : null; }
    const s = /^(.+?) wins? by (?:over|more than) (\d+(?:\.\d+)?)\b/i.exec(q.outcome);
    return s && HALF.test(s[2]) ? { q: { ...q, id, event, outcome: s[1] }, kind: "spread", team: s[1], line: s[2] } : null;
  }
  const at = q.event.indexOf(":"), event = at < 0 ? q.event : q.event.slice(0, at), label = at < 0 ? "" : q.event.slice(at + 1).trim();
  if (!label) return { q, kind: "winner", team: q.outcome, line: "" };
  const total = /^O\/U (\d+(?:\.\d+)?)$/.exec(label)?.[1], first = /^(.+?) vs\.? /.exec(event)?.[1] ?? "";
  if (total) return HALF.test(total) && /^over$/i.test(q.outcome) ? { q: { ...q, event, outcome: first }, kind: "total", team: null, line: total } : null;
  // "Spread -7.5" belongs to the outcome the listing names; "Spread: Suns (-3.5)" names the team.
  const spread = /^Spread:? (?:(.+?) \()?-(\d+(?:\.\d+)?)\)?$/.exec(label);
  if (!spread || !HALF.test(spread[2]) || (spread[1] && spread[1] !== q.outcome)) return null;
  return { q: { ...q, event }, kind: "spread", team: q.outcome, line: spread[2] };
}
/** Every listing on who wins, by how much, or points in all of one whole game of the five leagues. */
export function readAll(rows: readonly Listing[]): Read[] {
  const from = new Map(rows.flatMap((row) => { const w = asWinner(row); return w ? [[`${row.q.venue}|${row.q.id}`, { row, w }] as const] : []; }));
  // The matcher looks at a question by its address; a spread of Kalshi is handed over under its game's own, so each goes alone by kind.
  const out: Read[] = [];
  for (const kind of ["winner", "spread", "total"] as const) {
    const some = [...from.values()].filter((x) => x.w.kind === kind), by = new Map(some.map((x) => [`${x.w.q.venue}|${x.w.q.id}`, x]));
    for (const a of askedOf(some.map((x) => x.w.q)).asked) {
      const x = by.get(a.key)!, team = x.w.team == null ? "over" : teamIn(a.league, x.w.team);
      if (team) out.push({ key: `${a.game}|${kind}|${team}|${x.w.line}`, game: a.game, league: a.league, kind, row: x.row });
    }
  }
  return out;
}
export type Pair = { key: string; game: string; league: string; kind: Kind; kalshi: Listing; polymarket: Listing };
/** Listings of one key with exactly one on each exchange. */
export function pairsOf(read: readonly Read[]): { pairs: Pair[]; several: number } {
  const by = new Map<string, Read[]>();
  for (const r of read) by.set(r.key, [...(by.get(r.key) ?? []), r]);
  const pairs: Pair[] = [];
  let several = 0;
  for (const all of by.values()) {
    const k = all.filter((r) => r.row.q.venue === "kalshi"), p = all.filter((r) => r.row.q.venue === "polymarket");
    if (!k.length || !p.length) continue;
    if (k.length > 1 || p.length > 1) { several++; continue; }
    pairs.push({ key: k[0].key, game: k[0].game, league: k[0].league, kind: k[0].kind, kalshi: k[0].row, polymarket: p[0].row });
  }
  return { pairs, several };
}

/** What a rule does on one point, in a word that can be set beside the other's; "other" when it says something we do not read, null when it says nothing. */
export type Answer = "fair price" | "50-50" | "no" | "waits" | "waits two weeks" | "other" | null;
export type About = "moved" | "off" | "tie";
export function answerOf(h: HeldRule | undefined, about: About): Answer {
  const said = h ? heldSentences(h).filter((s) => namesOf(s).includes(about)) : [], got = new Set<Answer>();
  for (const s of said) {
    // "canceled entirely, with no make-up game" is about the call-off alone.
    if (about === "moved" && /\bcancell?ed\b/i.test(s) && !/\b(?:postpon|reschedul|delay)/i.test(s)) continue;
    const t = s.replace(/["“”\\]/g, "");
    if (about === "moved") got.add(/\bwithin (?:two|2) weeks\b/i.test(t) ? "waits two weeks" : /\bremains? open until\b.{0,60}\b(?:completed|finished|played)\b|\bclose after the rescheduled\b/i.test(t) ? "waits" : "other");
    else got.add(/\bfair (?:market )?(?:price|value)\b/i.test(t) ? "fair price" : /\b50\s?[-/–]\s?50\b/.test(t) ? "50-50" : /\bresolves? (?:to )?no\b/i.test(t) ? "no" : "other");
  }
  return got.size ? (got.size === 1 ? [...got][0] : "other") : null;
}
/** Why two listings of one game, side and line are not shown to be one bet; empty only when every point is said by both and is the same. */
export function whyNotOne(p: Pair): string[] {
  const why: string[] = [];
  const points: About[] = p.league === "NFL" && p.kind === "winner" ? ["moved", "off", "tie"] : ["moved", "off"];
  for (const about of points) {
    const k = answerOf(p.kalshi.held, about), m = answerOf(p.polymarket.held, about), name = { moved: "moved", off: "called off", tie: "tied" }[about];
    if (k == null || m == null) why.push(`${name}: ${k == null && m == null ? "neither rule we hold says" : `${k == null ? "Kalshi" : "Polymarket"}'s rule as we hold it does not say`}`);
    else if (k !== m || k === "other") why.push(k === m ? `${name}: both in words we do not read` : `${name}: ${k} on Kalshi, ${m} on Polymarket`);
  }
  return why;
}

const MIN = 60_000, cents = (x: number) => Math.round(x * 1e4) / 100;
export type Prices = { ageK: number; ageP: number; both: boolean; /** cents a share, fee included: the dearer less the cheaper, for yes and for no */ yes: { gap: number; on: string } | null; no: { gap: number; on: string } | null };
/** Both sides' price ages at one moment, and which exchange costs less after its own fee. `both`: each is fresh by the cards' own rule. */
export function pricesOf(p: Pick<Pair, "kalshi" | "polymarket">, now: number): Prices {
  const age = (l: Listing) => { const t = Date.parse(l.seenAt ?? ""); return Number.isFinite(t) ? Math.max(0, (now - t) / MIN) : Infinity; };
  const cost = (l: Listing, side: "yes" | "no") => {
    if (l.bid == null || l.ask == null || !(l.bid > 0) || !(l.ask < 1) || l.ask < l.bid) return null;
    const x = Math.round((side === "yes" ? l.ask : 1 - l.bid) * 1e6) / 1e6;
    return x + feeOf(l.q.venue, x, l.feeRate);
  };
  const set = (side: "yes" | "no") => { const k = cost(p.kalshi, side), m = cost(p.polymarket, side); return k == null || m == null ? null : { gap: cents(Math.abs(k - m)), on: k <= m ? "kalshi" : "polymarket" }; };
  const ageK = age(p.kalshi), ageP = age(p.polymarket);
  return { ageK, ageP, both: ageK <= RULE.priceMin && ageP <= RULE.priceMin, yes: set("yes"), no: set("no") };
}

const middle = (xs: number[]) => { const s = xs.filter(Number.isFinite).sort((a, b) => a - b); return s.length ? Math.round(s[Math.floor((s.length - 1) / 2)]) : null; };
export type Tally = { games: number; pairs: number; oneBet: number; prices: { medianAgeKalshi: number | null; medianAgePolymarket: number | null; bothFresh: number; freshAndPriced: number; cheaperByACent: number; cheaperOnKalshi: number } };
/** The counts of one group of pairs. `cheaperByACent`: among the pairs fresh and priced on both, those where yes or no costs a cent or more less on one of them. */
export function tally(pairs: readonly Pair[], now: number): Tally {
  const ps = pairs.map((p) => pricesOf(p, now)), fresh = ps.filter((x) => x.both && x.yes && x.no), best = fresh.map((x) => (x.yes!.gap >= x.no!.gap ? x.yes! : x.no!)).filter((x) => x.gap >= 1 - 1e-9);
  return {
    games: new Set(pairs.map((p) => p.game)).size, pairs: pairs.length, oneBet: pairs.filter((p) => !whyNotOne(p).length).length,
    prices: { medianAgeKalshi: middle(ps.map((x) => x.ageK)), medianAgePolymarket: middle(ps.map((x) => x.ageP)), bothFresh: ps.filter((x) => x.both).length, freshAndPriced: fresh.length, cheaperByACent: best.length, cheaperOnKalshi: best.filter((x) => x.on === "kalshi").length },
  };
}
