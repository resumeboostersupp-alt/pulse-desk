// card13 (register 2026-12-31-card13-weather-cards-forward): the practice cards on weather long shots, made at the end of the step in
// live.server.ts. OFF until switched on (/api/jobs?mode=weather-card-on&what=cards), and nothing without the switch for all cards and
// the record's own. Stored rows only. It writes into bet_shown first and the picture for the page after; the boards' BUYs and the
// running weather records are read or left alone, never touched.
//
// IMPORTS: relative ".ts" paths and "@/" for what is loaded late, as the other steps.
import type { HotQuote } from "../bets-board.ts";
import { eventsOf, markBuys } from "../card11/look.ts";
import type { Sql } from "../db.ts";
import { hasColumn } from "../game-start.server.ts";
import { WHY, type Card, type Why } from "../kpm157/card.ts";
import { RULE, WX_KIND } from "../kpm157/kinds.ts";
import { cardRow } from "../kpm157/shown.ts";
import { cardSwitch, endings, kv, PICTURE_OLD_MIN, put, shownBefore, soFar, writeShown } from "../kpm157/store.server.ts";
import { closedCard, type SoFar } from "../kpm157/words.ts";
import { chooseWx, wxDiffer, wxIn, wxLater } from "./cards.ts";
import { LIVE, WX_CARDS_ID, WX_JUDGE } from "./ids.ts";
import { recordSwitch, windowOf, type Now } from "./live.server.ts";
import { countCents } from "../kpm189/cents.server.ts";
import { whyNoWx } from "./words.ts";

export const CARDS_SWITCH = "card13-weather-cards-switch", PICTURE_KEY = "card13-weather-cards";
const MIN = 60_000, HOUR = 60 * MIN, PAST_H = 48, iso = (t: number) => new Date(t).toISOString();

export type WxCounts = { at: string; day: string; open: boolean; cities: number; citiesWithChance: number; checked: number; cards: number; none: Partial<Record<Why, number>>; boardBuys: number; written: number; notWritten: number; programsDiffer: number; note: string };
export type WxPicture = { v: 1; at: string; cards: Card[]; past: Card[]; counts: WxCounts; soFar: SoFar };

export const wxCardSwitch = async (sql: Sql) => (await import("../kpm156/reading.server.ts")).readSwitch(sql, CARDS_SWITCH);
export async function setWxCards(sql: Sql, on: boolean) {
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
export async function makeWxCards(sql: Sql, r: Now, opts: { dry?: boolean } = {}): Promise<{ ok: boolean; on: boolean; counts?: WxCounts; note?: string }> {
  const now = r.at, [cards, own, rec, table] = await Promise.all([cardSwitch(sql), wxCardSwitch(sql), recordSwitch(sql), hasColumn(sql, "bet_shown", "got_at")]), on = cards.on && own.on && rec.on;
  if (!opts.dry && (!on || !table)) return { ok: true, on, note: on ? "migration 0399 has not run" : "off: no card is written or shown" };
  // Outside the evening nothing is offered to the rule; the cards shown before still change their state.
  const all = r.open ? r.cities.flatMap((x) => (x.why ? [] : x.lines.map((l) => wxIn(x, l, r.day, now)))) : [], buys = all.length ? await boardBuys(sql, now) : new Set<string>(), list = buys ? all : [];
  const had = table ? await shownBefore(sql, now, "weather") : [], { cards: made, none, make } = chooseWx(list, had, now, buys ?? new Set());
  const counts: WxCounts = { at: iso(now), day: r.day, open: r.open, cities: r.cities.length, citiesWithChance: r.cities.filter((x) => !x.why).length, checked: list.length, cards: made.length, none, boardBuys: buys ? all.filter((x) => buys.has(`${x.venue}|${x.id}`)).length : 0, written: 0, notWritten: 0, programsDiffer: wxDiffer(made), note: buys ? "" : "the BUYs on the boards could not be read, so no card is made" };
  if (opts.dry) return { ok: true, on, counts };
  await countCents(sql, "weather", list, make, now);
  const w = await writeShown(sql, made.map((x) => cardRow(x, closedCard(x))), now, LIVE.cardRowsPerDay, "weather");
  counts.written = w.added.get("card") ?? 0;
  counts.notWritten = w.left;
  if (w.left) none.recordFull = (none.recordFull ?? 0) + w.left;
  await sql.query(`delete from bet_shown where what = 'card' and kind = $3 and first_at < $1::date and $2::timestamptz > $1::date + interval '${LIVE.keepDaysAfterJudge} days'`, [WX_JUDGE.on, iso(now), WX_KIND.kind]);
  const shown = markBuys(made.filter((x) => w.have.has(`card|${x.key}`)), eventsOf(all, buys ?? new Set())).map((x) => ({ ...x, firstAt: x.firstAt ?? iso(now) }));
  const old = await kv<WxPicture>(sql, PICTURE_KEY), keys = new Set(shown.map((x) => x.key)), fresh = new Map(list.map((x) => [`${x.venue}|${x.id}`, x]));
  const before = [...(old?.cards ?? []), ...(old?.past ?? [])].filter((x, i, a) => !keys.has(x.key) && now - Date.parse(x.firstAt ?? x.priceAt) < PAST_H * HOUR && a.findIndex((y) => y.key === x.key) === i);
  const ends = await endings(sql, before, now, { on: WX_JUDGE.on, id: WX_CARDS_ID, parts: 1 });
  const past = before.map((x) => wxLater({ ...x, state: "PRACTICE ONLY", stateWhy: null }, now, fresh.get(`${x.venue}|${x.id}`) ?? null, ends.free, ends.won.get(x.key) ?? null, make)).map((x): Card => (x.state === "PRACTICE ONLY" ? { ...x, state: "PASS", stateWhy: "We could not check it again." } : x)).slice(0, 10);
  await put(sql, PICTURE_KEY, { v: 1, at: iso(now), cards: shown, past, counts, soFar: await soFar(sql, now, "weather") } satisfies WxPicture);
  return { ok: true, on, counts };
}

/** What the page adds to its cards; null while a switch is off. A newer stored price can only turn a card to PASS. */
export async function wxView(sql: Sql, now: number): Promise<{ cards: Card[]; past: Card[]; why: string; soFar: SoFar } | null> {
  const [own, rec] = await Promise.all([wxCardSwitch(sql), recordSwitch(sql)]);
  if (!own.on || !rec.on) return null;
  const pic = await kv<WxPicture>(sql, PICTURE_KEY), p = pic?.v === 1 ? pic : null, old = !p || now - Date.parse(p.at) > PICTURE_OLD_MIN * MIN, held = p?.cards ?? [];
  const newest = held.length ? await import("@/lib/bets-board.server").then((m) => m.newestAll(sql)).catch(() => new Map<string, HotQuote>()) : new Map<string, HotQuote>();
  const all = held.map((c): Card => {
    const later = wxLater(c, now, null, false, null);
    if (later.state === "DONE" || later.state === "PASS") return later;
    if (old) return { ...c, state: "PASS", stateWhy: "The price we hold is too old." };
    const q = newest.get(`${c.venue}|${c.id}`), price = q && Date.parse(q.at) > Date.parse(c.priceAt) ? (c.side === "yes" ? q.ask : q.bid == null ? null : 1 - q.bid) : null;
    return price != null && price > c.limit + 1e-9 ? { ...c, state: "PASS", stateWhy: "The price is now too high." } : c;
  });
  const live = (c: Card) => c.state === "BET" || c.state === "PRACTICE ONLY";
  const past = (p?.past ?? []).map((c): Card => { const x = wxLater({ ...c, stateWhy: null }, now, null, false, null); return x.state === "DONE" && c.state !== "DONE" ? x : c; });
  return { cards: all.filter(live), past: [...all.filter((c) => !live(c)), ...past], why: whyNoWx(p?.counts ?? null, old, windowOf(now).open), soFar: p?.soFar ?? { cards: 0, games: 0, over: 0 } };
}

/** Counts only: the switch, the last run and the rows written. No result is read. */
export async function wxCardStatus(sql: Sql, now: number) {
  const on = await wxCardSwitch(sql), p = await kv<WxPicture>(sql, PICTURE_KEY);
  return { ...on, register: WX_CARDS_ID, judgedOn: WX_JUDGE.on, practice: RULE.practice, madeAt: p?.at ?? null, minutesOld: p ? Math.round((now - Date.parse(p.at)) / MIN) : null, cardsNow: p?.cards.length ?? 0, lastRun: p ? { ...p.counts, none: undefined, whyNot: Object.fromEntries(Object.entries(p.counts.none).map(([w, n]) => [WHY[w as Why], n])) } : null };
}
