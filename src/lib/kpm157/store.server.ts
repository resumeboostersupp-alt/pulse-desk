// kpm157 and kpm159: the half-hourly step behind /api/jobs?mode=bet-cards-make (its own job, after the BUY job), the switch, the
// counts and what the page reads. OFF until switched on: then nothing is written and nothing is shown. Stored rows only: no
// exchange is asked. Rows are written first and the picture for the page after, so nothing is shown that is not written down.
//
// IMPORTS: relative ".ts" paths and "@/" for what is loaded late, as the other steps.
import { markBuys } from "../card11/look.ts";
import { lookedWords, nextLook } from "../card3/empty.ts";
import type { Sql } from "../db.ts";
import { hasColumn } from "../game-start.server.ts";
import type { HotQuote } from "../bets-board.ts";
import { atQuote, cardOf, chooseCards, laterState, putAside, stillTold, WHY, type Card, type CardIn, type Shown, type Why } from "./card.ts";
import { amountB, limitB } from "./card-b.ts";
import { CARD_RULE_ID, CARDS_ID, CLOSED, BUYS_ID, COIN_KIND, JUDGE, LINE_KIND, MLB_KINDS, NBA_KINDS, NFL_KINDS, OPEN, RULE, WX_KIND } from "./kinds.ts";
import { gamesWithBuy, nextGame, questionsOf } from "./questions.ts";
import { buyRows, cardRow, leanRows, type ShownRow } from "./shown.ts";
import { closedCard, type SoFar } from "./words.ts";
import { keepNames, withGameAnswers, withGamePrices } from "../kpm186/places.server.ts";
import { countAges } from "../kpm188/places.server.ts";
import { countCents } from "../kpm189/cents.server.ts";
import { eventsOrNone, takesOrNot } from "../kpm185/spreads.server.ts";
import { readsClubs } from "../kpm187/clubs.server.ts";

export const SWITCH_KEY = "kpm157-switch", PICTURE_KEY = "kpm157-cards";
/** Places kept free for cards in the day's 200 rows. */
const FOR_CARDS = 50;
const KEEP_DAYS_AFTER_JUDGE = 90;
export const PICTURE_OLD_MIN = 75;

export type Counts = { at: string; checked: Record<string, number>; cards: Record<string, number>; none: Record<string, Partial<Record<Why, number>>>; closed: Record<string, number>; buys: Record<string, number>; leans: number; written: Record<string, number>; notWritten: number; programsDiffer: number; note: string };
export type Picture = { v: 1; at: string; cards: Card[]; past: Card[]; next: string | null; counts: Counts; soFar: SoFar };

const json = <T,>(v: unknown): T | null => { try { return (typeof v === "string" ? JSON.parse(v) : (v ?? null)) as T | null; } catch { return null; } };
export const kv = async <T,>(sql: Sql, key: string): Promise<T | null> => json<T>(((await sql.query(`select value from kv where key = $1`, [key])) as Array<{ value: unknown }>)[0]?.value);
export const put = (sql: Sql, key: string, value: unknown) => sql.query(`insert into kv (key, value, at) values ($1, $2::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`, [key, JSON.stringify(value)]);
const nyDay = (t: number) => new Date(t).toLocaleDateString("en-CA", { timeZone: "America/New_York" });

export const cardSwitch = async (sql: Sql): Promise<{ on: boolean; since: string | null }> => (await import("../kpm156/reading.server.ts")).readSwitch(sql, SWITCH_KEY);
export async function setCardSwitch(sql: Sql, on: boolean) {
  if (on && !(await hasColumn(sql, "bet_shown", "got_at"))) return { ok: false, note: "migration 0399 has not run" };
  return { ok: true, ...(await (await import("../kpm156/reading.server.ts")).setSwitch(sql, SWITCH_KEY, on)) };
}

const COLS = "what text, venue text, id text, side text, kind text, rule text, unit text, unit_day date, subject text, question text, held_until date, closes_at timestamptz, starts_at timestamptz, ends_at timestamptz, start_state text, price float8, fee float8, fee_rate float8, price_at timestamptz, chance float8, low float8, high float8, chance_at timestamptz, sources jsonb, size float8, limit_price float8, shares int, cost float8, words jsonb, edges jsonb";
const NAMES = COLS.split(", ").map((c) => c.split(" ")[0]).join(", ");
const keyOf = (r: Pick<ShownRow, "what" | "venue" | "id" | "side" | "kind">) => `${r.what}|${r.venue}|${r.id}|${r.side}|${r.kind}`;

/** Writes first showings and moves last_at of the others. Returns the keys that stand in the table now, and how many were left out by the ceiling. */
/** card1: coin cards have a ceiling of their own and stand outside every other count (2026-12-31-card1-coin-cards-rule). */
const COIN_ROW = `(what = 'card' and kind = '${COIN_KIND.kind}')`;
/** card7: and so have the NBA cards (2026-12-31-card7-nba-cards-forward). */
const NBA_ROW = `(what = 'card' and kind in (${NBA_KINDS.map((k) => `'${k.kind}'`).join(", ")}))`;
/** card2: and so have the cards from the bookmakers' odds (2026-12-31-card2-line-cards-forward). */
const LINE_ROW = `(what = 'card' and kind = '${LINE_KIND.kind}')`;
/** card13: and so have the weather cards (2026-12-31-card13-weather-cards-forward). */
const WX_ROW = `(what = 'card' and kind = '${WX_KIND.kind}')`;
/** card8: and so will the football cards, once an entry opens them (2026-12-31-card8-nfl-cards-rule); there is none yet. */
const NFL_ROW = `(what = 'card' and kind in (${NFL_KINDS.map((k) => `'${k.kind}'`).join(", ")}))`;
/** card10: and the baseball cards (2026-12-31-card10-mlb-cards-rule); there is none yet. */
const MLB_ROW = `(what = 'card' and kind in (${MLB_KINDS.map((k) => `'${k.kind}'`).join(", ")}))`;
/** Whose rows are counted together: hockey's cards with the BUYs and leans, the coin cards, the NBA cards, the bookmakers' odds, the weather cards. */
export type Group = "main" | "coins" | "nba" | "nfl" | "mlb" | "lines" | "weather";
const ROWS: Record<Group, string> = { main: `not ${COIN_ROW} and not ${NBA_ROW} and not ${LINE_ROW} and not ${NFL_ROW} and not ${MLB_ROW} and not ${WX_ROW}`, coins: COIN_ROW, nba: NBA_ROW, nfl: NFL_ROW, mlb: MLB_ROW, lines: LINE_ROW, weather: WX_ROW };
export async function writeShown(sql: Sql, rows: readonly ShownRow[], now: number, most: number, group: Group = "main"): Promise<{ have: Set<string>; added: Map<string, number>; left: number }> {
  const one = [...new Map(rows.map((r) => [keyOf(r), r])).values()], at = new Date(now).toISOString(), day = nyDay(now);
  if (!one.length) return { have: new Set(), added: new Map(), left: 0 };
  const seen = (await sql.query(`update bet_shown s set last_at = $2::timestamptz, times = s.times + 1 from jsonb_to_recordset($1::jsonb) as x(what text, venue text, id text, side text, kind text)
     where s.what = x.what and s.venue = x.venue and s.id = x.id and s.side = x.side and s.kind = x.kind returning s.what, s.venue, s.id, s.side, s.kind`, [JSON.stringify(one.map(({ what, venue, id, side, kind }) => ({ what, venue, id, side, kind }))), at])) as ShownRow[];
  const have = new Set(seen.map(keyOf)), fresh = one.filter((r) => !have.has(keyOf(r)));
  const [{ n }] = (await sql.query(`select count(*)::int as n from bet_shown where day = $1::date and ${ROWS[group]}`, [day])) as Array<{ n: number }>;
  const fit = fresh.slice(0, Math.max(0, most - Number(n)));
  const done = fit.length ? ((await sql.query(`insert into bet_shown (${NAMES}, day, first_at, last_at) select ${NAMES}, $2::date, $3::timestamptz, $3::timestamptz from jsonb_to_recordset($1::jsonb) as x(${COLS}) on conflict do nothing returning what, venue, id, side, kind`, [JSON.stringify(fit), day, at])) as ShownRow[]) : [];
  const added = new Map<string, number>();
  for (const r of done) { have.add(keyOf(r)); added.set(r.what, (added.get(r.what) ?? 0) + 1); }
  return { have, added, left: fresh.length - done.length };
}

/** The first price stored 1 to 60 minutes after a first showing, once. From the kept snapshots and the newest stored quote. */
export async function fillGot(sql: Sql, newest: ReadonlyMap<string, HotQuote>, now: number): Promise<number> {
  const open = (await sql.query(`select s.what, s.venue, s.id, s.side, s.kind, s.first_at, b.at, b.bid, b.ask from bet_shown s
      left join lateral (select at, bid, ask from bet_snaps b where b.venue = s.venue and b.id = s.id and b.at > s.first_at + interval '1 minute' and b.at <= s.first_at + interval '60 minutes' and b.bid is not null and b.ask is not null order by b.at limit 1) b on true
     where s.got_at is null and s.first_at > $1::timestamptz - interval '3 hours' and s.first_at < $1::timestamptz - interval '1 minute'`, [new Date(now).toISOString()])) as Array<Record<string, unknown>>;
  const got = open.flatMap((r) => {
    const first = new Date(r.first_at as string).getTime(), q = newest.get(`${r.venue}|${r.id}`), late = q ? Date.parse(q.at) - first : NaN;
    const all = [r.at == null ? null : { at: new Date(r.at as string).getTime(), bid: Number(r.bid), ask: Number(r.ask) }, q && q.bid != null && q.ask != null && late > 60_000 && late <= 3600_000 ? { at: first + late, bid: q.bid, ask: q.ask } : null].filter((x) => x != null).sort((a, b) => a.at - b.at);
    return all.length ? [{ what: r.what, venue: r.venue, id: r.id, side: r.side, kind: r.kind, p: r.side === "yes" ? all[0].ask : 1 - all[0].bid, at: new Date(all[0].at).toISOString() }] : [];
  });
  if (got.length) await sql.query(`update bet_shown s set got_price = x.p, got_at = x.at from jsonb_to_recordset($1::jsonb) as x(what text, venue text, id text, side text, kind text, p float8, at timestamptz) where s.what = x.what and s.venue = x.venue and s.id = x.id and s.side = x.side and s.kind = x.kind and s.got_at is null`, [JSON.stringify(got)]);
  return got.length;
}

/** Cards shown in the last days, for the caps: what each game and this New York day already carry. */
export async function shownBefore(sql: Sql, now: number, group: Group = "main"): Promise<Array<Shown & { eventDay: string }>> {
  const rows = (await sql.query(`select venue, id, side, kind, unit, unit_day::text as unit_day, cost, shares, words, first_at, day::text as day from bet_shown where what = 'card' and ${ROWS[group]} and first_at > $1::timestamptz - interval '9 days'`, [new Date(now).toISOString()])) as Array<Record<string, unknown>>;
  const today = nyDay(now);
  return rows.map((r) => ({ key: `${r.venue}|${r.id}|${r.side}|${r.kind}`, eventKey: String(r.unit), eventDay: String(r.unit_day).slice(0, 10), cost: Number(r.cost), shares: Number(r.shares), win: Number(json<{ win?: number }>(r.words)?.win ?? 0), firstAt: new Date(r.first_at as string).toISOString(), today: String(r.day).slice(0, 10) === today }));
}
export async function soFar(sql: Sql, now: number, group: Group = "main"): Promise<SoFar> {
  const [r] = (await sql.query(`select count(*)::int as cards, count(distinct unit)::int as games, count(*) filter (where ends_at < $1::timestamptz)::int as over from bet_shown where what = 'card' and ${ROWS[group]}`, [new Date(now).toISOString()])) as SoFar[];
  return { cards: Number(r.cards), games: Number(r.games), over: Number(r.over) };
}

type Read = { list: CardIn[]; closed: Record<string, number>; next: string | null; buys: ShownRow[]; /** card11: hockey games that carry a BUY on the boards */ buyGames: Set<string>; leans: ShownRow[]; newest: ReadonlyMap<string, HotQuote>; note: string };
/** Everything the step reads: the visitor's boards, our kept chances, the shown Best bets list. */
async function readNow(sql: Sql, now: number, write: boolean): Promise<Read> {
  const [{ visitorBoard, boardVerdicts, newestAll }, { verdictContext }, { shownLines }, { shownView2 }, { newestLines }, { rowStart }] = await Promise.all([
    import("@/lib/bets-board.server"), import("@/lib/bet-verdict.server"), import("@/lib/algo29/live.server"), import("@/lib/kpm156/view2.server"), import("@/lib/game-start.server"), import("@/lib/game-start")]);
  const [s, ctx, kept, newest, two, one, lines] = await Promise.all([visitorBoard(sql, now), verdictContext(sql, now).catch(() => null), shownLines(sql, now), newestAll(sql), shownView2(sql, now), kv<{ best?: { rows: import("../best-bets.ts").BestBet[] } }>(sql, "top-picks-view"), newestLines(sql).catch(() => new Map<string, string>())]);
  const START = { ahead: "over an hour before", inside: "within the hour before", started: "after the start", unknown: "start not known" } as const;
  const start = (venue: string, id: string) => { const x = rowStart([{ venue, id }], now, lines); return x ? START[x] : null; };
  // kpm185: hockey's Polymarket point spreads, read by their own rule, only if this record had no card before the first run that could take one.
  const spreads = (await takesOrNot(sql, "nhlCards", now, write)) ? await eventsOrNone(sql, s.rows.map((b) => ({ venue: b.venue, id: b.id, url: b.url, event: b.event, outcome: b.outcome, other: b.otherName ?? null })), new Set(["NHL"] as const)) : null;
  // kpm187: the same for Kalshi's bets on the four clubs it writes with two letters.
  const clubs = await readsClubs(sql, "nhlCards", now, write);
  const q = questionsOf(s.rows, kept, spreads?.events, clubs), best = two ?? one?.best ?? null, buys = buyRows(s.rows, boardVerdicts(s, ctx, now), ctx?.refs ?? new Map(), s.matched, start);
  const buyGames = gamesWithBuy(s.rows, new Set(buys.map((b) => `${b.venue}|${b.id}`)), kept, clubs);
  // kpm186: the answers of the gap check's own requests beside these questions, while its switch is on.
  return { list: await withGameAnswers(sql, q.list, now), closed: q.closed as Record<string, number>, next: nextGame(kept, now), buys, buyGames, leans: leanRows(best?.rows ?? [], start, BUYS_ID), newest, note: kept ? "" : "no fresh chance of ours: algo29's step or its show switch is off, or its last run is over an hour old" };
}

const count = <T,>(xs: readonly T[], f: (x: T) => string) => xs.reduce<Record<string, number>>((a, x) => ({ ...a, [f(x)]: (a[f(x)] ?? 0) + 1 }), {});
/** The second program over every card made now. */
export const differs = (cards: readonly Card[]) => cards.filter((c) => {
  const b = amountB(c, RULE.practice, RULE.practice * RULE.perEvent, RULE.practice * RULE.perDay);
  return limitB(c.near, c.venue, c.feeRate) !== c.limit || c.practice.shares > Math.max(b.shares, c.firstAt ? Infinity : 0);
}).length;

/** One run. `dry`: work it out and count, write nothing. Works out counts with the switch off as well, dry only. */
export async function makeCards(sql: Sql, now = Date.now(), opts: { dry?: boolean } = {}): Promise<{ ok: boolean; on: boolean; counts?: Counts; note?: string }> {
  const { on } = await cardSwitch(sql), table = await hasColumn(sql, "bet_shown", "got_at");
  if (!opts.dry && (!on || !table)) return { ok: true, on, note: on ? "migration 0399 has not run" : "off: nothing is written or shown" };
  const r = await readNow(sql, now, !opts.dry), had = table ? await shownBefore(sql, now) : [], { cards, none } = chooseCards(r.list, had, now);
  const counts: Counts = { at: new Date(now).toISOString(), checked: count(r.list, (x) => x.kind), cards: count(cards, (c) => c.kind), none, closed: r.closed, buys: count(r.buys, (b) => b.kind), leans: r.leans.length, written: {}, notWritten: 0, programsDiffer: differs(cards), note: r.note };
  if (opts.dry) return { ok: true, on, counts };
  await keepNames(sql, "hockey", r.list, cardOf, now);
  await countAges(sql, r.list, now);
  await countCents(sql, "hockey", r.list, cardOf, now);
  const c = await writeShown(sql, cards.map((x) => cardRow(x, closedCard(x))), now, RULE.rowsPerDay);
  const b = await writeShown(sql, [...r.buys, ...r.leans], now, RULE.rowsPerDay - FOR_CARDS);
  counts.written = Object.fromEntries([...c.added, ...b.added]);
  counts.notWritten = c.left + b.left;
  await fillGot(sql, r.newest, now);
  await sql.query(`delete from bet_shown where ${ROWS.main} and first_at < $1::date and $2::timestamptz > $1::date + interval '${KEEP_DAYS_AFTER_JUDGE} days'`, [JUDGE.on, new Date(now).toISOString()]);
  // Only what is written down is shown; a card the ceiling left out is counted and not shown.
  const shown = markBuys(cards.filter((x) => c.have.has(`card|${x.key}`)), r.buyGames).map((x) => ({ ...x, firstAt: x.firstAt ?? new Date(now).toISOString() }));
  for (const x of cards.filter((y) => !c.have.has(`card|${y.key}`))) (none[x.kind] ??= {}).recordFull = (none[x.kind].recordFull ?? 0) + 1;
  const old = await kv<Picture>(sql, PICTURE_KEY), now1 = new Set(shown.map((x) => x.key)), fresh = new Map(r.list.map((x) => [`${x.venue}|${x.id}|${x.kind}`, x]));
  const before = [...(old?.cards ?? []), ...(old?.past ?? [])].filter((x, i, all) => !now1.has(x.key) && stillTold(x, now) && all.findIndex((y) => y.key === x.key) === i);
  const results = await endings(sql, before, now);
  const past = before.map((x) => laterState({ ...x, state: "PRACTICE ONLY", stateWhy: null }, now, fresh.get(`${x.venue}|${x.id}|${x.kind}`) ?? null, JUDGE.on, results.free, results.won.get(x.key) ?? null)).map((x) => putAside(x, fresh.has(`${x.venue}|${x.id}|${x.kind}`))).slice(0, 40);
  await put(sql, PICTURE_KEY, { v: 1, at: new Date(now).toISOString(), cards: shown, past, next: r.next, counts, soFar: await soFar(sql, now) } satisfies Picture);
  return { ok: true, on, counts };
}

/** How cards ended: read only once this record's own judge has read all its parts, on or after its day. Until then no result is looked at. */
export async function endings(sql: Sql, cards: readonly Card[], now: number, of: { on: string; id: string; parts: number } = { on: JUDGE.on, id: CARDS_ID, parts: 4 }): Promise<{ free: boolean; won: Map<string, boolean> }> {
  const none = { free: false, won: new Map<string, boolean>() };
  if (new Date(now).toISOString().slice(0, 10) < of.on) return none;
  const { algo11Params } = await import("../algo11/params.ts");
  const [{ n }] = (await sql.query(`select count(*)::int as n from kv where key like $1`, [`${algo11Params.keyPrefix}${of.id}#%`])) as Array<{ n: number }>;
  if (Number(n) < of.parts) return none;
  const rows = cards.length ? ((await sql.query(`select venue, id, yes from bet_results where yes is not null and (venue, id) in (select * from unnest($1::text[], $2::text[]))`, [cards.map((c) => c.venue), cards.map((c) => c.id)])) as Array<{ venue: string; id: string; yes: boolean }>) : [];
  const yes = new Map(rows.map((r) => [`${r.venue}|${r.id}`, r.yes]));
  return { free: true, won: new Map(cards.flatMap((c) => { const y = yes.get(`${c.venue}|${c.id}`); return y == null ? [] : [[c.key, (c.side === "yes") === y] as [string, boolean]]; })) };
}

export type CardsView = { /** card45: one line on the other pages while a practice card is open; only while its switch is on */ line?: boolean; /** card44: old cards can be looked for, and the record of the made-up $100; only while its switch is on */ find?: boolean; /** card34: the three sentences for a first visit, and the looks that go with them; only while its switch is on */ first?: boolean; /** card33: how a bet ends, in plain words; only while its switch is on */ ends?: boolean; /** card29: the site's clock and the next look, for the one list; only while its switch is on */ look?: import("../card29/list.ts").Look; /** card42: when each kind is judged and how far its count is; only while its switch is on */ whenKnow?: import("../card42/words.ts").WhenView; /** card20: easier words and their order; only while its switch is on */ easy?: boolean; /** card20: what each card's own rule says, by "venue|id"; absent when it could not be read */ rules?: Record<string, string>; /** card15: say what the day of each count can tell; only while its switch is on */ know?: boolean; /** card18: say what made-up winters did to a made-up $100; only while its switch is on */ winter?: boolean; at: string; cards: Card[]; past: Card[]; why: string; when: string; soFar: SoFar; /** card1: the count of coin cards, while they are on */ coinsSoFar?: SoFar | null; /** card7: the count of NBA cards, while they are on */ nbaSoFar?: SoFar | null; /** card2: the count of cards from the bookmakers' odds, while they are on */ linesSoFar?: SoFar | null; /** card13: the count of weather cards, while they are on */ wxSoFar?: SoFar | null };
const whenWords = (ats: ReadonlyArray<string | null | undefined>, now: number, next: string | null) => `${nextLook(ats, now)}${next ? ` The next hockey game starts ${new Date(next).toLocaleString("en-US", { timeZone: "America/New_York", weekday: "long", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}, New York time.` : ""}`;
/** Why there is no hockey card: the last run's own counts, with its age (card3/empty.ts). */
export function whyNone(p: Picture | null, now: number): string {
  if (!p || now - Date.parse(p.at) > PICTURE_OLD_MIN * 60_000) return "Our last check is too old to use.";
  const checked = Object.values(p.counts.checked).reduce((a, b) => a + b, 0);
  if (!checked) return p.counts.note ? "We have no fresh chance of our own right now." : "There is no hockey game close enough to check.";
  const all: Partial<Record<Why, number>> = {};
  for (const o of Object.values(p.counts.none)) for (const [w, n] of Object.entries(o) as Array<[Why, number]>) all[w] = (all[w] ?? 0) + n;
  const cards = Object.values(p.counts.cards).reduce((a, b) => a + b, 0);
  return lookedWords({ at: p.counts.at, checked, cards, none: all }, "hockey", now);
}

const KEPT_MS = 60_000, viewKept = new WeakMap<object, { at: number; p: Promise<CardsView | null> }>();
/** What the page shows; null while the switch is off. A card's price is checked against the newest stored one and can only turn to PASS. */
export async function cardsView(sql: Sql, now = Date.now()): Promise<CardsView | null> {
  const k = viewKept.get(sql as object);
  if (k && Math.abs(now - k.at) < KEPT_MS) return k.p;
  const p = readView(sql, now);
  viewKept.set(sql as object, { at: now, p });
  p.catch(() => viewKept.delete(sql as object));
  return p;
}
/** The same, not kept: card44 puts down what stands here. */
export async function readView(sql: Sql, now: number): Promise<CardsView | null> {
  if (!(await cardSwitch(sql)).on) return null;
  // card46: these wait for nothing of each other, so they are asked together; each fails by itself, as before.
  const [coins, nba, wx, pic, know, winter, whenKnow] = await Promise.all([
    import("../card1/coins.server.ts").then((m) => m.coinView(sql, now)).catch(() => null),
    import("../card7/cards.server.ts").then((m) => m.nbaView(sql, now)).catch(() => null),
    import("../card13/cards.server.ts").then((m) => m.wxView(sql, now)).catch(() => null),
    kv<Picture>(sql, PICTURE_KEY),
    import("../card15/know.server.ts").then((m) => m.knowOn(sql)).catch(() => false),
    import("../card18/winter.server.ts").then((m) => m.winterOn(sql)).catch(() => false),
    import("../card42/count.server.ts").then((m) => m.whenForPage(sql, now)).catch(() => null)]), stored = pic?.v === 1 ? pic : null;
  const newest = stored?.cards.length ? await import("@/lib/bets-board.server").then((m) => m.newestAll(sql)).then((m) => withGamePrices(sql, m)).catch(() => new Map<string, HotQuote>()) : new Map<string, HotQuote>();
  const old = stored != null && now - Date.parse(stored.at) > PICTURE_OLD_MIN * 60_000;
  const all = (stored?.cards ?? []).map((c): Card => {
    const q = atQuote(c, newest.get(`${c.venue}|${c.id}`));
    if (q.state === "PASS" && !(c.endsAt && now >= Date.parse(c.endsAt))) return q;
    return laterState(c, now, null, JUDGE.on, false, null);
  });
  const cards = old ? [] : all.filter((c) => c.state === "BET" || c.state === "PRACTICE ONLY"), gone = all.filter((c) => c.state === "PASS" || c.state === "DONE");
  // card2, last in the list: the bookmakers' odds, and never on a game that has a card above.
  const lines = await import("../card2/cards.server.ts").then((m) => m.lineView(sql, now, [...cards, ...(nba?.cards ?? [])])).catch(() => null);
  const view: CardsView = { ...(whenKnow ? { whenKnow } : {}), ...(know ? { know } : {}), ...(winter ? { winter } : {}), at: stored?.at ?? new Date(now).toISOString(), cards: [...cards, ...(nba?.cards ?? []), ...(coins?.cards ?? []), ...(wx?.cards ?? []), ...(lines?.cards ?? [])], past: [...(lines?.past ?? []), ...(nba?.past ?? []), ...(coins?.past ?? []), ...(wx?.past ?? []), ...gone, ...(stored?.past ?? []).map((c) => (c.state === "PASS" ? { ...laterState({ ...c, stateWhy: null }, now, null, JUDGE.on, false, null), ...(c.endsAt && now >= Date.parse(c.endsAt) ? {} : { state: "PASS" as const, stateWhy: c.stateWhy }) } : c))], why: [whyNone(stored, now), nba?.why, coins?.why, wx?.why, lines?.why].filter(Boolean).join(" "), when: whenWords([stored?.at, coins?.at], now, stored?.next && Date.parse(stored.next) > now ? stored.next : null), soFar: stored?.soFar ?? { cards: 0, games: 0, over: 0 }, ...(coins ? { coinsSoFar: coins.soFar } : {}), ...(nba ? { nbaSoFar: nba.soFar } : {}), ...(lines ? { linesSoFar: lines.soFar } : {}), ...(wx ? { wxSoFar: wx.soFar } : {}) };
  // card20: last, and only while its switch is on: one read of the stored rules of the cards shown. A failure leaves the cards as they are.
  const said = await import("../card20/easy.server.ts").then((m) => m.withEasy(sql, view)).catch(() => view);
  // card46: each of these only adds its own mark to the picture, so they are asked together.
  const marks = await Promise.all([
    import("../card29/look.server.ts").then((m) => m.withLook(sql, said, [stored?.at, coins?.at], now)).catch(() => said),
    import("../card33/ends.server.ts").then((m) => m.withEnds(sql, said)).catch(() => said),
    import("../card34/first.server.ts").then((m) => m.withFirst(sql, said)).catch(() => said),
    import("../card44/keep.server.ts").then((m) => m.withFind(sql, said)).catch(() => said),
    import("../card45/line.server.ts").then((m) => m.withLine(sql, said)).catch(() => said)]);
  return Object.assign({}, ...marks) as CardsView;
}

/** Counts only: the switch, what the last run made and why the rest has none, and the rows written. No result is read. */
export async function cardsStatus(sql: Sql, now = Date.now()) {
  const on = await cardSwitch(sql), table = await hasColumn(sql, "bet_shown", "got_at"), pic = await kv<Picture>(sql, PICTURE_KEY);
  const rows = table ? await sql.query(`select what, kind, count(*)::int as rows, count(distinct unit)::int as units, count(got_at)::int as with_later_price, count(*) filter (where day = $1::date)::int as today, min(first_at) as first, max(last_at) as last from bet_shown group by 1, 2 order by 1, 2`, [nyDay(now)]) : "migration 0399 has not run";
  const last = pic?.counts ?? null, coins = await import("../card1/coins.server.ts").then((m) => m.coinCardStatus(sql, now)).catch((e: unknown) => ({ on: false, note: e instanceof Error ? e.message.slice(0, 160) : "not read" })), nba = await import("../card7/cards.server.ts").then((m) => m.nbaCardStatus(sql, now)).catch((e: unknown) => ({ on: false, note: e instanceof Error ? e.message.slice(0, 160) : "not read" })), lines = await import("../card2/cards.server.ts").then((m) => m.lineCardStatus(sql, now)).catch((e: unknown) => ({ on: false, note: e instanceof Error ? e.message.slice(0, 160) : "not read" }));
  const weather = await import("../card13/cards.server.ts").then((m) => m.wxCardStatus(sql, now)).catch((e: unknown) => ({ on: false, note: e instanceof Error ? e.message.slice(0, 160) : "not read" }));
  return {
    ok: true, ...on, rule: CARD_RULE_ID, judgedOn: JUDGE.on, madeAt: pic?.at ?? null, cardsNow: pic?.cards.length ?? 0,
    kinds: [
      ...OPEN.map((k) => ({ kind: k.name, mayHaveACard: true, checked: last?.checked[k.kind] ?? 0, cards: last?.cards[k.kind] ?? 0, whyNot: Object.fromEntries(Object.entries(last?.none[k.kind] ?? {}).map(([w, n]) => [WHY[w as Why], n])) })),
      ...Object.entries(CLOSED).map(([k, c]) => ({ kind: c.name, mayHaveACard: false, checked: last?.closed[k] ?? 0, cards: 0, whyNot: c.why, entries: c.entries })),
    ],
    lastRun: last, coins, nba, lines, weather, rows, note: "Counts only. How a card or a BUY came out is read once, on the registered day.",
  };
}
