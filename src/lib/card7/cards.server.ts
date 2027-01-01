// card7 (register 2026-12-31-card7-nba-cards-forward): the practice cards on NBA games, made at the end of the step in live.server.ts.
// OFF until switched on (/api/jobs?mode=nba-chance-on&what=cards), and nothing without the switch for cards and the record's own.
// Stored rows only. It writes into bet_shown first and the picture for the page after; the boards' BUYs and their record are read,
// never touched.
//
// IMPORTS: relative ".ts" paths and "@/" for what is loaded late, as the other steps.
import type { HotQuote } from "../bets-board.ts";
import type { Sql } from "../db.ts";
import { hasColumn } from "../game-start.server.ts";
import { chooseCards, laterState, WHY, type Card, type Why } from "../kpm157/card.ts";
import { NBA_KINDS, RULE } from "../kpm157/kinds.ts";
import { cardRow } from "../kpm157/shown.ts";
import { cardSwitch, differs, endings, kv, PICTURE_OLD_MIN, put, shownBefore, soFar, writeShown } from "../kpm157/store.server.ts";
import { closedCard, type SoFar } from "../kpm157/words.ts";
import { nbaIn, nbaMaker } from "./cards.ts";
import { keepNames, withGameAnswers, withGamePrices } from "../kpm186/places.server.ts";
import { eventsOf, markBuys } from "../card11/look.ts";
import { LIVE, NBA_CARDS_ID, NBA_JUDGE } from "./ids.ts";
import { recordSwitch, type Now } from "./live.server.ts";
import { takesOrNot } from "../kpm185/spreads.server.ts";

export const CARDS_SWITCH = "card7-nba-cards-switch", PICTURE_KEY = "card7-nba-cards";
const MIN = 60_000, HOUR = 60 * MIN, KEEP_DAYS_AFTER_JUDGE = 90, PAST_H = 36, KINDS_SQL = NBA_KINDS.map((k) => `'${k.kind}'`).join(", ");
const iso = (t: number) => new Date(t).toISOString();

export type NbaCounts = { at: string; games: number; gamesWithChance: number; checked: number; cards: number; none: Record<string, Partial<Record<Why, number>>>; boardBuys: number; written: number; notWritten: number; programsDiffer: number; note: string };
export type NbaPicture = { v: 1; at: string; cards: Card[]; past: Card[]; counts: NbaCounts; soFar: SoFar };

export const nbaCardSwitch = async (sql: Sql) => (await import("../kpm156/reading.server.ts")).readSwitch(sql, CARDS_SWITCH);
export async function setNbaCards(sql: Sql, on: boolean) {
  if (on && !(await hasColumn(sql, "bet_shown", "got_at"))) return { ok: false, note: "migration 0399 has not run" };
  return { ok: true, ...(await (await import("../kpm156/reading.server.ts")).setSwitch(sql, CARDS_SWITCH, on)) };
}
/** The bets the boards call a BUY now; null when that cannot be read, and then no card is made. */
async function boardBuys(sql: Sql, now: number): Promise<Set<string> | null> {
  try {
    const [{ visitorBoard, boardVerdicts }, { verdictContext }] = await Promise.all([import("@/lib/bets-board.server"), import("@/lib/bet-verdict.server")]);
    const [s, ctx] = await Promise.all([visitorBoard(sql, now), verdictContext(sql, now)]);
    return new Set([...boardVerdicts(s, ctx, now)].filter(([, v]) => v.call !== "NO BET").map(([k]) => k));
  } catch { return null; }
}

/** One run on what the step has just read. `dry`: work it out and count, write nothing; it does so with the switches off as well. */
export async function makeNbaCards(sql: Sql, r: Now, opts: { dry?: boolean } = {}): Promise<{ ok: boolean; on: boolean; counts?: NbaCounts; note?: string }> {
  const now = r.at, [cards, own, rec, table] = await Promise.all([cardSwitch(sql), nbaCardSwitch(sql), recordSwitch(sql), hasColumn(sql, "bet_shown", "got_at")]), on = cards.on && own.on && rec.on;
  if (!opts.dry && (!on || !table)) return { ok: true, on, note: on ? "migration 0399 has not run" : "off: no card is written or shown" };
  // kpm185: a Polymarket point spread read by its own rule, only if this record had no card before the first run that could take one.
  const byRule = await takesOrNot(sql, "nbaCards", now, !opts.dry);
  const all = await withGameAnswers(sql, r.lines.filter((l) => !l.byRule || byRule).flatMap((l) => nbaIn(l, now) ?? []), now), buys = all.length ? await boardBuys(sql, now) : new Set<string>(), list = buys ? all : [], make = nbaMaker(buys ?? new Set());
  const had = table ? await shownBefore(sql, now, "nba") : [], { cards: made, none } = chooseCards(list, had, now, make);
  const counts: NbaCounts = { at: iso(now), games: r.ahead.length, gamesWithChance: r.ahead.filter((x) => !x.why).length, checked: list.length, cards: made.length, none, boardBuys: buys ? all.filter((x) => buys.has(`${x.venue}|${x.id}`)).length : 0, written: 0, notWritten: 0, programsDiffer: differs(made), note: buys ? r.note : "the BUYs on the boards could not be read, so no card is made" };
  if (opts.dry) return { ok: true, on, counts };
  await keepNames(sql, "basketball", list, make, now);
  const w = await writeShown(sql, made.map((x) => cardRow(x, closedCard(x))), now, LIVE.cardRowsPerDay, "nba");
  counts.written = w.added.get("card") ?? 0;
  counts.notWritten = w.left;
  for (const x of made) if (!w.have.has(`card|${x.key}`)) (none[x.kind] ??= {}).recordFull = (none[x.kind].recordFull ?? 0) + 1;
  await sql.query(`delete from bet_shown where what = 'card' and kind in (${KINDS_SQL}) and first_at < $1::date and $2::timestamptz > $1::date + interval '${KEEP_DAYS_AFTER_JUDGE} days'`, [NBA_JUDGE.on, iso(now)]);
  const shown = markBuys(made.filter((x) => w.have.has(`card|${x.key}`)), eventsOf(all, buys ?? new Set())).map((x) => ({ ...x, firstAt: x.firstAt ?? iso(now) }));
  const old = await kv<NbaPicture>(sql, PICTURE_KEY), keys = new Set(shown.map((x) => x.key)), fresh = new Map(list.map((x) => [`${x.venue}|${x.id}`, x]));
  const before = [...(old?.cards ?? []), ...(old?.past ?? [])].filter((x, i, a) => !keys.has(x.key) && now - Date.parse(x.firstAt ?? x.priceAt) < PAST_H * HOUR && a.findIndex((y) => y.key === x.key) === i);
  const ends = await endings(sql, before, now, { on: NBA_JUDGE.on, id: NBA_CARDS_ID, parts: 4 });
  const past = before.map((x) => laterState({ ...x, state: "PRACTICE ONLY", stateWhy: null }, now, fresh.get(`${x.venue}|${x.id}`) ?? null, NBA_JUDGE.on, ends.free, ends.won.get(x.key) ?? null, make)).map((x): Card => (x.state === "PRACTICE ONLY" ? { ...x, state: "PASS", stateWhy: "Another card took its place." } : x)).slice(0, 10);
  await put(sql, PICTURE_KEY, { v: 1, at: iso(now), cards: shown, past, counts, soFar: await soFar(sql, now, "nba") } satisfies NbaPicture);
  return { ok: true, on, counts };
}

/** Why there is no basketball card, in one or two sentences. */
export function whyNoNba(p: NbaPicture | null, now: number): string {
  if (!p || now - Date.parse(p.at) > PICTURE_OLD_MIN * MIN) return "Our last look at the basketball bets is too old to use.";
  const { checked, none, games, gamesWithChance } = p.counts, sum: Partial<Record<Why, number>> = {};
  for (const o of Object.values(none)) for (const [w, n] of Object.entries(o) as Array<[Why, number]>) sum[w] = (sum[w] ?? 0) + n;
  if (!games) return "No NBA game starts in the next two days.";
  if (!gamesWithChance) return `We have no chance of our own for NBA games yet. Each team needs ten finished games first.`;
  if (!checked) return "We found no NBA bet to check right now.";
  const top = (Object.entries(sum) as Array<[Why, number]>).sort((a, b) => b[1] - a[1])[0];
  return `We checked ${checked} NBA ${checked === 1 ? "bet" : "bets"}. ${top ? `For most of them: ${WHY[top[0]][0].toLowerCase()}${WHY[top[0]].slice(1)}` : "The cards we had are no longer good."}`;
}

/** What the page adds to its cards; null while a switch is off. A newer stored price can only turn a card to PASS. */
export async function nbaView(sql: Sql, now: number): Promise<{ cards: Card[]; past: Card[]; why: string; soFar: SoFar } | null> {
  const [own, rec] = await Promise.all([nbaCardSwitch(sql), recordSwitch(sql)]);
  if (!own.on || !rec.on) return null;
  const pic = await kv<NbaPicture>(sql, PICTURE_KEY), p = pic?.v === 1 ? pic : null, old = !p || now - Date.parse(p.at) > PICTURE_OLD_MIN * MIN, held = p?.cards ?? [];
  const newest = held.length ? await import("@/lib/bets-board.server").then((m) => m.newestAll(sql)).then((m) => withGamePrices(sql, m)).catch(() => new Map<string, HotQuote>()) : new Map<string, HotQuote>();
  const all = held.map((c): Card => {
    const later = laterState(c, now, null, NBA_JUDGE.on, false, null);
    if (later.state === "DONE" || later.state === "PASS") return later;
    if (old) return { ...c, state: "PASS", stateWhy: "The price we hold is too old." };
    const q = newest.get(`${c.venue}|${c.id}`), price = q && Date.parse(q.at) > Date.parse(c.priceAt) ? (c.side === "yes" ? q.ask : q.bid == null ? null : 1 - q.bid) : null;
    return price != null && price > c.limit + 1e-9 ? { ...c, state: "PASS", stateWhy: "The price is now too high." } : c;
  });
  const live = (c: Card) => c.state === "BET" || c.state === "PRACTICE ONLY";
  const past = (p?.past ?? []).map((c): Card => { const x = laterState({ ...c, stateWhy: null }, now, null, NBA_JUDGE.on, false, null); return x.state === "DONE" ? (c.state === "DONE" ? c : x) : c; });
  return { cards: all.filter(live), past: [...all.filter((c) => !live(c)), ...past], why: whyNoNba(p, now), soFar: p?.soFar ?? { cards: 0, games: 0, over: 0 } };
}

/** Counts only: the switch, the last run and the rows written. No result is read. */
export async function nbaCardStatus(sql: Sql, now: number) {
  const on = await nbaCardSwitch(sql), p = await kv<NbaPicture>(sql, PICTURE_KEY);
  return { ...on, register: NBA_CARDS_ID, judgedOn: NBA_JUDGE.on, practice: RULE.practice, madeAt: p?.at ?? null, minutesOld: p ? Math.round((now - Date.parse(p.at)) / MIN) : null, cardsNow: p?.cards.length ?? 0, lastRun: p ? { ...p.counts, none: undefined, whyNot: Object.fromEntries(Object.entries(p.counts.none).map(([k, o]) => [k, Object.fromEntries(Object.entries(o).map(([w, n]) => [WHY[w as Why], n]))])) } : null, soFar: p?.soFar ?? null };
}
