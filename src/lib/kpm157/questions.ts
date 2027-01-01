// kpm159: hockey bets with a chance of ours (algo29, kept every half hour) as questions for the card maker. Pure.
import type { BoardBet } from "../bets-board.ts";
import type { KeptGame, KeptLines } from "../algo29/show.ts";
import type { Ask } from "../algo29/score-chance.ts";
import { askOf, gameOf } from "../algo29/state.ts";
import type { CardIn } from "./card.ts";
import { openKind, type ClosedKind } from "./kinds.ts";

const goals = (n: number) => `${n} ${n === 1 ? "goal" : "goals"}`;
/** The question in plain words, for the side the listing calls Yes. */
export function plainQuestion(q: Ask, home: string, away: string): string {
  if (q.kind === "total") return `Will the ${away} and the ${home} score ${goals(Math.ceil(q.line))} or more in all?`;
  const team = q.side === "home" ? home : away;
  if (q.kind === "winner") return `Will the ${team} beat the ${q.side === "home" ? away : home}?`;
  if (q.line >= 0) return `Will the ${team} beat the ${q.side === "home" ? away : home} by ${goals(Math.ceil(q.line))} or more?`;
  return `Will the ${team} win, or lose by no more than ${goals(Math.floor(-q.line))}?`;
}
/** The same bet asked from the other side, for an exchange that gives each side a name. */
export function otherQuestion(q: Ask, home: string, away: string): string {
  if (q.kind === "total") return `Will the ${away} and the ${home} score ${goals(Math.floor(q.line))} or fewer in all?`;
  return plainQuestion({ kind: q.kind, side: q.side === "home" ? "away" : "home", line: q.line === 0 ? 0 : -q.line }, home, away);
}
/** A hockey game with its breaks; a longer one is called over a little late, never early. */
export const NHL_HOURS = 3.5;
const scoreWords = (g: KeptGame) => (g.home == null || g.away == null ? null : `${g.homeName} ${g.home}, ${g.awayName} ${g.away}${g.clock ? `, ${g.clock}` : ""}`);

/** Every kept line as a question, or the closed kind it falls under. `byRule` (kpm185): the text to read a Polymarket point spread by, whose listing names no team. `clubs` (kpm187): Kalshi's two-letter clubs too. */
export function questionsOf(rows: readonly BoardBet[], kept: KeptLines | null, byRule?: ReadonlyMap<string, string>, clubs = false): { list: CardIn[]; closed: Partial<Record<ClosedKind, number>> } {
  const list: CardIn[] = [], closed: Partial<Record<ClosedKind, number>> = {};
  if (!kept) return { list, closed };
  const no = (k: ClosedKind) => { closed[k] = (closed[k] ?? 0) + 1; };
  for (const r of rows) {
    const l = kept.lines[`${r.venue}|${r.id}`], g = l ? kept.games[l[0]] : null;
    if (!l || !g) continue;
    if (g.g.league !== "NHL") { no("nfl"); continue; }
    const kind = `nhl-${l[1]}-${g.pre ? "before" : "live"}`, k = openKind(kind);
    if (!k || !g.passed.includes(l[1])) { no("gamesNotPassed"); continue; }
    const a = askOf({ venue: r.venue, id: r.id, eventId: r.eventId, event: byRule?.get(`${r.venue}|${r.id}`) ?? r.event, outcome: r.outcome, other: r.otherName, url: r.url }, [g.g], clubs);
    if (!a || g.g.startsAt == null) continue;
    const what = plainQuestion(a.ask, g.homeName, g.awayName), other = otherQuestion(a.ask, g.homeName, g.awayName), p = l[2], clip = (x: number) => Math.min(1, Math.max(0, Math.round(x * 1e4) / 1e4));
    // On Polymarket each side has a name of its own; "yes" is the outcome the listing names.
    const named = r.venue === "polymarket" && r.outcome && r.otherName;
    list.push({
      kind, venue: r.venue, id: r.id, eventKey: `NHL|${g.g.day}|${g.g.away}|${g.g.home}`, eventDay: g.g.day, event: `${g.awayName} at ${g.homeName}`,
      what: { yes: what, no: named ? other : what }, pick: named ? { yes: `"${r.outcome}"`, no: `"${r.otherName}"` } : { yes: "YES", no: "NO" },
      chance: p, low: clip(p - k.half), high: clip(p + k.half), chanceAt: kept.at,
      bid: r.bid, ask: r.ask, bidSize: r.bidSize, askSize: r.askSize, feeRate: r.feeRate, priceAt: r.seenAt,
      startsAt: g.g.startsAt, endsAt: new Date(Date.parse(g.g.startsAt) + NHL_HOURS * 3600_000).toISOString(), score: scoreWords(g), scoreAt: g.scoreAt,
    });
  }
  return { list, closed };
}
/** card11: hockey games on which the boards have a BUY now, whatever it asks, under the name a card's game has. */
export function gamesWithBuy(rows: readonly BoardBet[], buys: ReadonlySet<string>, kept: KeptLines | null, clubs = false): Set<string> {
  const games = (kept?.games ?? []).map((g) => g.g).filter((g) => g.league === "NHL");
  return new Set(games.length ? rows.filter((r) => buys.has(`${r.venue}|${r.id}`)).flatMap((r) => { const g = gameOf(r, games, clubs); return g ? [`NHL|${g.day}|${g.away}|${g.home}`] : []; }) : []);
}
/** The next hockey game with a chance of ours; null when none is known. */
export function nextGame(kept: KeptLines | null, now: number): string | null {
  const t = (kept?.games ?? []).filter((g) => g.g.league === "NHL" && g.pre && g.g.startsAt && Date.parse(g.g.startsAt) > now).map((g) => g.g.startsAt!).sort((a, b) => Date.parse(a) - Date.parse(b));
  return t[0] ?? null;
}
