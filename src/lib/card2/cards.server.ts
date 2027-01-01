// card2 (register 2026-12-31-card2-line-cards-forward): the step behind /api/jobs?mode=line-cards-make, called by the Watch right after
// line-read, when the exchanges' prices and the bookmakers' lines have just been stored together. OFF until switched on, and
// nothing without the switch for cards and the one for the reads. Stored rows only: it asks nobody. It writes into bet_shown first
// and the picture for the page after; the boards' BUYs and their record are read, never touched.
//
// IMPORTS: relative ".ts" paths and "@/" for what is loaded late, as the other steps.
import type { Sql } from "../db.ts";
import type { HotQuote } from "../bets-board.ts";
import { hasColumn } from "../game-start.server.ts";
import { chooseCards, laterState, WHY, type Card, type Why } from "../kpm157/card.ts";
import { LINE_KIND } from "../kpm157/kinds.ts";
import { cardRow } from "../kpm157/shown.ts";
import { cardSwitch, differs, endings, kv, PICTURE_KEY, PICTURE_OLD_MIN, put, shownBefore, soFar, writeShown } from "../kpm157/store.server.ts";
import { closedCard, type SoFar } from "../kpm157/words.ts";
import { keepNames, withGameAnswers, withGamePrices } from "../kpm186/places.server.ts";
import { dayOf } from "./plan.ts";
import { gameOfCard, gapsOf, lineIn, lineMaker, type Gaps } from "./cards.ts";
import { besideLines, listedStart } from "./games.ts";
import { eventsOf, markBuys } from "../card11/look.ts";
import { LINE, LINE_CARDS_ID, LINE_JUDGE, READ } from "./ids.ts";
import type { Name } from "../kpm186/places.ts";
import { freshLines, openOf, openWinners, readStatus, readSwitchOn } from "./read.server.ts";
import { easternDay } from "../sports-slate.ts";

export const LINE_SWITCH = "card2-cards-switch", LINE_PICTURE = "card2-line-cards", TOTALS = "card2-line-totals";
/** Pictures of the kinds that go first where a game has two cards: hockey's own (kpm159), then the NBA's own (card7). */
const OLDER = [PICTURE_KEY, "card7-nba-cards"] as const;
const MIN = 60_000, HOUR = 60 * MIN, KEEP_DAYS_AFTER_JUDGE = 90, PAST_H = 36;
const iso = (t: number) => new Date(t).toISOString();

export type LineCounts = {
  at: string; /** open bets on who wins a game of the five leagues, and their games that start today and have not begun */ questions: number; gamesToday: number;
  /** listed games of the lines still fresh, questions and games found on them */ lines: number; matched: number; matchedGames: number; notMatched: Record<string, number>;
  linesUnderAnHour: number; gaps: Gaps; checked: number; cards: number; none: Partial<Record<Why, number>>; written: number; notWritten: number; programsDiffer: number; note: string;
};
export type LinePicture = { v: 1; at: string; cards: Card[]; past: Card[]; /** the last run that had a line to work with */ counts: LineCounts; soFar: SoFar };
/** Summed over the runs that had fresh lines, each question once a run: what the owner asked to be honest about. */
export type Totals = { since: string; runs: number; matched: number; games: number; cards: number } & Gaps;

export const lineSwitchOn = async (sql: Sql) => (await import("../kpm156/reading.server.ts")).readSwitch(sql, LINE_SWITCH);
export async function setLineCards(sql: Sql, on: boolean) {
  if (on && !(await hasColumn(sql, "bet_shown", "got_at"))) return { ok: false, note: "migration 0399 has not run" };
  return { ok: true, ...(await (await import("../kpm156/reading.server.ts")).setSwitch(sql, LINE_SWITCH, on)) };
}
/** The bets the boards call a BUY now; null when that cannot be read, and then no card is made. */
async function boardBuys(sql: Sql, now: number): Promise<Set<string> | null> {
  try {
    const [{ visitorBoard, boardVerdicts }, { verdictContext }] = await Promise.all([import("@/lib/bets-board.server"), import("@/lib/bet-verdict.server")]);
    const [s, ctx] = await Promise.all([visitorBoard(sql, now), verdictContext(sql, now)]);
    return new Set([...boardVerdicts(s, ctx, now)].filter(([, v]) => v.call !== "NO BET").map(([k]) => k));
  } catch { return null; }
}
const isLive = (c: Card) => c.state === "BET" || c.state === "PRACTICE ONLY";
/** Games that have a card of our own chance at this moment. */
export const gamesWithACard = (cards: readonly Card[], now: number): Set<string> => new Set(cards.filter((c) => isLive(c) && now < Date.parse(c.goodUntil)).flatMap((c) => gameOfCard(c) ?? []));
async function olderGames(sql: Sql, now: number): Promise<Set<string>> {
  const pics = await Promise.all(OLDER.map((k) => kv<{ at: string; cards: Card[] }>(sql, k)));
  return gamesWithACard(pics.flatMap((p) => (p && now - Date.parse(p.at) <= PICTURE_OLD_MIN * MIN ? p.cards : [])), now);
}

const sum = (a: number[], b: number[]) => a.map((x, i) => x + (b[i] ?? 0));
/** One run. `dry`: work it out and count, write nothing; it does so with the switches off as well. */
export async function makeLineCards(sql: Sql, now = Date.now(), opts: { dry?: boolean } = {}): Promise<{ ok: boolean; on: boolean; counts?: LineCounts; note?: string }> {
  const [cards, own, reads, table] = await Promise.all([cardSwitch(sql), lineSwitchOn(sql), readSwitchOn(sql), hasColumn(sql, "bet_shown", "got_at")]), on = cards.on && own.on && reads.on;
  if (!opts.dry && (!on || !table)) return { ok: true, on, note: on ? "migration 0399 has not run" : "off: nothing is written or shown" };
  const hour = await freshLines(sql, now, 60), lines = hour.filter((l) => now - Date.parse(l.said) <= LINE.freshMin * MIN), { open } = openOf(await openWinners(sql, now)), today = easternDay(now);
  const { found, unsure } = besideLines(open, lines), all = await withGameAnswers(sql, open.flatMap((b) => { const f = found.get(b.key), x = f && lineIn(b, f); return x ? [x] : []; }), now);
  const buys = all.length ? await boardBuys(sql, now) : new Set<string>(), list = buys ? all : [], make = lineMaker(buys ?? new Set(), await olderGames(sql, now)), had = table ? await shownBefore(sql, now, "lines") : [];
  const { cards: made, none } = chooseCards(list, had, now, make), why = none[LINE_KIND.kind] ?? {};
  const counts: LineCounts = {
    at: iso(now), questions: open.length, gamesToday: new Set(open.filter((b) => { const s = listedStart(b.q); return s != null && s > now && easternDay(s) === today; }).map((b) => b.game)).size,
    lines: lines.length, matched: found.size, matchedGames: new Set(all.map((x) => x.eventKey)).size, notMatched: lines.length ? unsure : {}, linesUnderAnHour: hour.length, gaps: gapsOf(all, now), checked: list.length, cards: made.length, none: why, written: 0, notWritten: 0, programsDiffer: differs(made),
    note: !buys ? "the BUYs on the boards could not be read, so no card is made" : lines.length ? "" : "no line read in the last 15 minutes: lists are read at most three times a day, shortly before the games",
  };
  if (opts.dry) return { ok: true, on, counts };
  // kpm186: today's games of the leagues whose odds may be read; their chance is not known before that read.
  const near = new Set(dayOf(open, now).slice(0, READ.perDay).map((x) => x.league));
  await keepNames(sql, "odds", open.flatMap((b): Name[] => ((b.q.venue === "kalshi" || b.q.venue === "polymarket") && near.has(b.league) && b.start != null && b.start > now && easternDay(b.start) === today ? [[b.q.venue, b.q.id, b.start, 0, null]] : [])), null, now);
  const w = await writeShown(sql, made.map((x) => cardRow(x, closedCard(x))), now, LINE.rowsPerDay, "lines");
  counts.written = w.added.get("card") ?? 0;
  counts.notWritten = w.left;
  if (w.left) why.recordFull = (why.recordFull ?? 0) + w.left;
  await sql.query(`delete from bet_shown where what = 'card' and kind = $3 and first_at < $1::date and $2::timestamptz > $1::date + interval '${KEEP_DAYS_AFTER_JUDGE} days'`, [LINE_JUDGE.on, iso(now), LINE_KIND.kind]);
  const old = await kv<LinePicture>(sql, LINE_PICTURE), fresh = new Map(list.map((x) => [`${x.venue}|${x.id}`, x])), withBuy = eventsOf(all, buys ?? new Set()), shown = markBuys(made.filter((x) => w.have.has(`card|${x.key}`)), withBuy).map((x) => ({ ...x, firstAt: x.firstAt ?? iso(now) }));
  const keys = new Set(shown.map((x) => x.key)), before = [...(old?.cards ?? []), ...(old?.past ?? [])].filter((x, i, a) => !keys.has(x.key) && now - Date.parse(x.firstAt ?? x.priceAt) < PAST_H * HOUR && a.findIndex((y) => y.key === x.key) === i);
  const ends = await endings(sql, before, now, { on: LINE_JUDGE.on, id: LINE_CARDS_ID, parts: 2 });
  // A card outlives the run that made it by at most 40 minutes of its line; without a newer line the last price alone can end it.
  const later = before.map((x) => { const was = laterState({ ...x, state: "PRACTICE ONLY", stateWhy: null }, now, fresh.get(`${x.venue}|${x.id}`) ?? null, LINE_JUDGE.on, ends.free, ends.won.get(x.key) ?? null, make); return isLive(was) && fresh.has(`${x.venue}|${x.id}`) ? { ...was, state: "PASS" as const, stateWhy: "Another card took its place." } : isLive(was) && x.state === "PASS" ? x : was; });
  const still = later.filter(isLive);
  await put(sql, LINE_PICTURE, { v: 1, at: iso(now), cards: [...shown, ...still], past: later.filter((x) => !isLive(x)).slice(0, 10), counts: lines.length || !old ? counts : old.counts, soFar: await soFar(sql, now, "lines") } satisfies LinePicture);
  if (lines.length) {
    const t = await kv<Totals>(sql, TOTALS), g = counts.gaps;
    await put(sql, TOTALS, { since: t?.since ?? iso(now), runs: (t?.runs ?? 0) + 1, matched: (t?.matched ?? 0) + counts.matched, games: (t?.games ?? 0) + counts.matchedGames, cards: (t?.cards ?? 0) + counts.written, withPrice: (t?.withPrice ?? 0) + g.withPrice, under15: (t?.under15 ?? 0) + g.under15, left: sum(g.left, t?.left ?? []), leftAnyAge: sum(g.leftAnyAge, t?.leftAnyAge ?? []) } satisfies Totals);
  }
  return { ok: true, on, counts };
}

/** Why there is no card from the bookmakers' odds, in one or two sentences. */
export function whyNoLine(p: LinePicture | null, now: number): string {
  if (!p || now - Date.parse(p.at) > PICTURE_OLD_MIN * MIN) return "Our last look at the bookmakers' odds is too old to use.";
  const { counts: c } = p, top = (Object.entries(c.none) as Array<[Why, number]>).sort((a, b) => b[1] - a[1])[0];
  if (easternDay(Date.parse(c.at)) !== easternDay(now) || !c.lines) return "We read the bookmakers' odds about an hour before most games start. Look again then.";
  if (!c.checked) return "None of the games on the bookmakers' lists had a bet we could check.";
  return `We checked ${c.checked} ${c.checked === 1 ? "bet" : "bets"} against the bookmakers' odds. ${top ? `For most of them: ${WHY[top[0]][0].toLowerCase()}${WHY[top[0]].slice(1)}`.replace("for what we think the chance is", "for the chance the bookmakers give") : "The cards we had are no longer good."}`;
}

/** What the page adds to its cards; null while a switch is off. `older`: the other kinds' cards on the page, which go first on a game. */
export async function lineView(sql: Sql, now: number, older: readonly Card[]): Promise<{ cards: Card[]; past: Card[]; why: string; soFar: SoFar } | null> {
  const [own, reads] = await Promise.all([lineSwitchOn(sql), readSwitchOn(sql)]);
  if (!own.on || !reads.on) return null;
  const pic = await kv<LinePicture>(sql, LINE_PICTURE), p = pic?.v === 1 ? pic : null, held = p?.cards ?? [], first = gamesWithACard(older, now);
  const newest = held.length ? await import("@/lib/bets-board.server").then((m) => m.newestAll(sql)).then((m) => withGamePrices(sql, m)).catch(() => new Map<string, HotQuote>()) : new Map<string, HotQuote>();
  const all = held.map((c): Card => {
    const later = laterState(c, now, null, LINE_JUDGE.on, false, null);
    if (!isLive(later)) return later;
    if (first.has(c.eventKey)) return { ...c, state: "PASS", stateWhy: "Another card took its place." };
    const q = newest.get(`${c.venue}|${c.id}`), price = q && Date.parse(q.at) > Date.parse(c.priceAt) ? (c.side === "yes" ? q.ask : q.bid == null ? null : 1 - q.bid) : null;
    return price != null && price > c.limit + 1e-9 ? { ...c, state: "PASS", stateWhy: "The price is now too high." } : c;
  });
  const past = (p?.past ?? []).map((c): Card => { const x = laterState({ ...c, stateWhy: null }, now, null, LINE_JUDGE.on, false, null); return x.state === "DONE" && c.state !== "DONE" ? x : c; });
  return { cards: all.filter(isLive), past: [...all.filter((c) => !isLive(c)), ...past], why: whyNoLine(p, now), soFar: p?.soFar ?? { cards: 0, games: 0, over: 0 } };
}

/** Counts only: both switches, the reads, the last run with lines and the sums since the start. No result is read. */
export async function lineCardStatus(sql: Sql, now: number) {
  const [on, reads, p, totals] = await Promise.all([lineSwitchOn(sql), readStatus(sql, now), kv<LinePicture>(sql, LINE_PICTURE), kv<Totals>(sql, TOTALS)]);
  return {
    ok: true, ...on, register: LINE_CARDS_ID, judgedOn: LINE_JUDGE.on, madeAt: p?.at ?? null, cardsNow: p?.cards.length ?? 0,
    lastRunWithLines: p ? { ...p.counts, whyNot: Object.fromEntries(Object.entries(p.counts.none).map(([w, n]) => [WHY[w as Why], n])), none: undefined } : null,
    gapsAt: "room of 2 cents or more after the fee, with a range of 3, 5 and 8 points either way; the cards use 8", totals, soFar: p?.soFar ?? null, reads,
    note: "Counts only. How a card came out is read once, on the registered day.",
  };
}
