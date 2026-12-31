// audit34: hands kpm151's map its rows (register 2026-12-30-kpm151-where-buys-go-wrong).
//   /api/jobs?mode=buys-map          a line a kind: how many BUYs, how many are free, settled and priced; no figure
//   /api/jobs?mode=buys-map&go=1     reads the kinds whose time has come, each once, and keeps the map (kv buys-map:<day>)
// A kind waits for its registered day. A contract an open test still holds is left out whole and counted (held.ts), and its
// ending is not asked for. A kind is read when nothing of it is held any more, or before that when its free BUYs already fill
// the entry's own floors; never on less, because each kind is read once. Both map programs must agree. Store only.
import type { Entry } from "../algo10/calendar.ts";
import { subjectOf } from "../bets-board.ts";
import type { Sql } from "../db.ts";
import { bookFacts, emptyBook, startState, type StartBook } from "../game-start.ts";
import { startsFor } from "../game-start.server.ts";
import { feeOf } from "../kpm157/card.ts";
import { mapA } from "../kpm151/map-a.ts";
import { mapB } from "../kpm151/map-b.ts";
import { FREE_FROM, KINDS, MAP_ID, type BuyRow, type Kind, type MapOut, type StartState } from "../kpm151/row.ts";
import { bundledRegister, heldBy, openTests, sortOf, type Held, type Sort } from "./held.ts";
import { parts } from "./models4-b.ts";
import { BUYS_SQL } from "./got.server.ts";

/** Weather is the same kind as player props with a later day of its own. */
export const WEATHER_FROM = "2027-03-31";
export const FLOORS = { first: { units: 60, days: 20 }, later: { units: 30, days: 8 } } as const;
const KEY = "buys-map:";
type Raw = Record<string, unknown>;
type Side = { venue: string; id: string; side: string };
export type Buy = Omit<BuyRow, "paid"> & { part: string | null; legs: Side[]; sorts: Sort[] };
const num = (v: unknown): number | null => (v == null || !Number.isFinite(Number(v)) ? null : Number(v));
const ms = (v: unknown): number | null => { const t = v == null ? NaN : new Date(v as string).getTime(); return Number.isFinite(t) ? t : null; };
const buyAt = (side: string, q: { bid: number; ask: number }) => (side === "yes" ? q.ask : 1 - q.bid);
/** The rate behind a stored fee, so that the later price is charged the same way; the dearer of it and the standard rate is taken. */
const rateOf = (venue: string, price: number, fee: number) => (venue === "polymarket" && price > 0.01 && price < 0.99 ? Math.max(0, fee / (price * (1 - price))) : null);
const START: Record<string, StartState> = { ahead: "over an hour before", inside: "within the hour before", started: "after the start", unknown: "start not known" };

/** Every BUY of the kinds, without how it ended. */
export async function readBuys(sql: Sql, now: number, kinds: readonly Kind[] = KINDS): Promise<{ buys: Buy[]; left: Record<string, Record<string, number>> }> {
  const rows = (await sql.query(
    `select b.*, coalesce(b.event_id, e.event_id, t.event_id) as ev, coalesce(b.event, t.event) as words, coalesce(t.category, m.category) as category, g.bid, g.ask, h.bid as other_bid, h.ask as other_ask
       from ${BUYS_SQL} b left join bet_mark_events e on e.venue = b.venue and e.id = b.id left join bets t on t.venue = b.venue and t.id = b.id
       left join lateral (select category from bet_marks m where m.venue = b.venue and m.id = b.id and m.category <> '' order by day limit 1) m on true
       left join bet_got g on g.venue = b.venue and g.id = b.id and g.buy_at = b.at left join bet_got h on h.venue = b.other_venue and h.id = b.other_id and h.buy_at = b.at
      where b.kind = any($3::text[]) order by b.kind, b.venue, b.id, b.side`, ["2026-12-01T00:00:00Z", new Date(now).toISOString(), kinds])) as Raw[];
  const left: Record<string, Record<string, number>> = {}, drop = (k: string, why: string) => { const o = (left[k] ??= {}); o[why] = (o[why] ?? 0) + 1; };
  const books = new Map<string, StartBook>();
  for (const venue of ["kalshi", "polymarket"]) {
    const ids = [...new Set(rows.filter((r) => r.venue === venue).map((r) => String(r.id)))];
    books.set(venue, ids.length ? await startsFor(sql, venue, ids).catch(() => emptyBook()) : emptyBook());
  }
  // One question on two exchanges is one unit: a pair ties the two events together.
  const up = new Map<string, string>(), root = (x: string): string => { let at = x; for (let n = up.get(at); n !== undefined && n !== at; n = up.get(at)) at = n; return at; };
  const tie = (a: string, b: string) => { const x = root(a), y = root(b); if (x !== y) up.set(x < y ? y : x, x < y ? x : y); };
  const game = (venue: string, id: string) => (venue === "kalshi" ? /^KX(NFL|NHL|NBA|MLB|WNBA|NCAAF|NCAAB|EPL|MLS)[A-Z0-9]*-(\d\d[A-Z]{3}\d\d[A-Z0-9]+)/.exec(id) : null);
  const eventOf = (venue: string, id: string, ev: unknown) => { const g = game(venue, id); return g ? `game|${g[1]}|${g[2]}` : `${venue}|${ev ? String(ev) : venue === "kalshi" && id.includes("-") ? id.slice(0, id.lastIndexOf("-")) : id}`; };
  const buys: Buy[] = [];
  for (const r of rows) {
    const kind = r.kind as Kind, venue = String(r.venue), id = String(r.id), side = String(r.side), price = num(r.price), cost = num(r.cost), at = ms(r.at), closeAt = ms(r.closes_at), otherCost = num(r.other_cost);
    const pair = kind === "cross" || kind === "ladder" || kind === "best-lock-in", other: Side | null = r.other_id ? { venue: String(r.other_venue), id: String(r.other_id), side: String(r.other_side) } : null;
    if (price == null || cost == null || at == null || closeAt == null || (venue !== "kalshi" && venue !== "polymarket") || (side !== "yes" && side !== "no")) { drop(kind, "a price, a time or a side is missing"); continue; }
    if (pair && (!other || otherCost == null)) { drop(kind, "the second side of the pair is missing"); continue; }
    const words = String(r.words ?? ""), subject = String(r.subject || "") || subjectOf(String(r.category ?? ""), words || id), event = eventOf(venue, id, r.ev);
    tie(`c|${venue}|${id}`, event);
    if (other) { tie(`c|${other.venue}|${other.id}`, eventOf(other.venue, other.id, null)); tie(`c|${venue}|${id}`, `c|${other.venue}|${other.id}`); }
    const q = num(r.bid) == null || num(r.ask) == null ? null : { bid: num(r.bid)!, ask: num(r.ask)! }, o = num(r.other_bid) == null || num(r.other_ask) == null ? null : { bid: num(r.other_bid)!, ask: num(r.other_ask)! };
    const got = (s: Side, x: { bid: number; ask: number }, rate: number | null) => { const p = buyAt(s.side, x); return p + feeOf(s.venue, p, rate); };
    const one = q ? got({ venue, id, side }, q, rateOf(venue, price, cost - price)) : null, two = pair && other ? (o ? got(other, o, null) : null) : 0;
    const starts = r.starts == null ? null : String(r.starts), facts = bookFacts(books.get(venue)!, venue, id), quoted = ms(r.quote_at);
    const subj = r.part === "props" ? "Player props" : subject;
    buys.push({
      kind, part: r.part == null ? null : String(r.part), venue: venue as BuyRow["venue"], unit: event, subject, price, costWritten: cost + (pair ? otherCost! : 0), costGot: one == null || two == null ? null : one + two, chance: num(r.chance), at, closeAt,
      ageMin: quoted == null ? null : (at - quoted) / 60_000, start: subject === "Sports" ? (START[startState(starts ? { ...facts, stated: [...(facts.stated ?? []), starts] } : facts, at)] ?? "start not known") : "not a game",
      legs: [{ venue, id, side }, ...(pair && other ? [other] : [])], sorts: [sortOf({ id, subject: subj, event: words }), ...(other ? [sortOf({ id: other.id, subject: subj, event: words })] : [])],
    });
  }
  for (const b of buys) b.unit = root(b.unit);
  return { buys, left };
}

/** Whether these BUYs can fill the entry's floors for the whole kind, counted as the map counts them. */
export function fills(buys: ReadonlyArray<Pick<Buy, "unit" | "closeAt" | "costGot">>): boolean {
  const day = (t: number) => Math.floor(t / 86_400_000), last = new Map<string, number>(), priced = new Set(buys.filter((b) => b.costGot != null).map((b) => b.unit));
  for (const b of buys) last.set(b.unit, Math.max(last.get(b.unit) ?? 0, day(b.closeAt)));
  const days = [...new Set(last.values())].sort((a, b) => a - b), first = new Set(days.slice(0, Math.floor((days.length * 2) / 3)));
  const part = (early: boolean) => { const mine = [...last].filter(([u, d]) => priced.has(u) && first.has(d) === early); return { units: mine.length, days: new Set(mine.map(([, d]) => d)).size }; };
  const a = part(true), b = part(false);
  return a.units >= FLOORS.first.units && a.days >= FLOORS.first.days && b.units >= FLOORS.later.units && b.days >= FLOORS.later.days;
}

export type MapOpts = { now?: number; go?: boolean; register?: Entry[]; open?: (id: string) => boolean; second?: (rows: readonly BuyRow[]) => MapOut };
export async function buysMap(sql: Sql, opts: MapOpts = {}): Promise<Record<string, unknown>> {
  const now = opts.now ?? Date.now(), today = new Date(now).toISOString().slice(0, 10), base = { registerId: MAP_ID, today };
  const kept = (await sql.query(`select key, value from kv where key like $1 order by key`, [`${KEY}%`])) as Array<{ key: string; value: unknown }>;
  const stored = kept.map((k) => (typeof k.value === "string" ? JSON.parse(k.value) : k.value) as { kinds: Kind[] }), done = new Set(stored.flatMap((s) => s.kinds));
  const from = (k: Kind, part: string | null) => (k === "own" && part === "weather" ? WEATHER_FROM : FREE_FROM[k]);
  const due = KINDS.filter((k) => today >= FREE_FROM[k] && !done.has(k));
  const wait = KINDS.filter((k) => today < FREE_FROM[k]).map((k) => ({ kind: k, from: FREE_FROM[k] }));
  if (!due.length) return { ok: !opts.go, ...base, ...(opts.go ? { refused: "No kind is due that has not been read. Nothing was read." } : {}), wait, stored };

  const entries = opts.register ?? (await bundledRegister()), set = opts.open ? null : await openTests(entries), isOpen = opts.open ?? ((id: string) => set!.has(id));
  const by = new Map<Sort, Held>(), heldOf = (s: Sort): Held => { const h = by.get(s) ?? heldBy(s, entries, isOpen); by.set(s, h); return h; };
  const { buys, left } = await readBuys(sql, now, due);
  const isFree = (b: Buy) => today >= from(b.kind, b.part) && b.sorts.every((s) => heldOf(s).open.length === 0);
  const free = buys.filter((b) => isFree(b) && b.closeAt < now);
  // That an ending is stored, for the free ones only; never which.
  const legs = [...new Map(free.flatMap((b) => b.legs).map((l) => [`${l.venue}|${l.id}`, l])).values()], args = [legs.map((l) => l.venue), legs.map((l) => l.id)];
  const has = new Set(legs.length ? ((await sql.query(`select r.venue, r.id from bet_results r join unnest($1::text[], $2::text[]) as k(venue, id) on k.venue = r.venue and k.id = r.id`, args)) as Side[]).map((r) => `${r.venue}|${r.id}`) : []);
  const settled = free.filter((b) => b.legs.every((l) => has.has(`${l.venue}|${l.id}`)));
  const lines = due.map((kind) => {
    const mine = buys.filter((b) => b.kind === kind), held = mine.filter((b) => !isFree(b)), ends = settled.filter((b) => b.kind === kind);
    const days = [...new Set(held.flatMap((b) => [...b.sorts.map((s) => heldOf(s).notBefore), from(b.kind, b.part)]).filter((d): d is string => d != null && d > today))].sort();
    const ready = ends.length > 0 && (held.length === 0 || fills(ends));
    return { kind, buys: mine.length, held: held.length, heldUntilAtLeast: days.at(0) ?? null, allFreeFrom: days.at(-1) ?? null, freeButNotSettled: mine.length - held.length - ends.length, settled: ends.length, withALaterPrice: ends.filter((b) => b.costGot != null).length, units: new Set(ends.map((b) => b.unit)).size, closingDays: new Set(ends.map((b) => Math.floor(b.closeAt / 86_400_000))).size, leftOut: left[kind] ?? {}, ready };
  });
  const ready = lines.filter((l) => l.ready).map((l) => l.kind);
  if (!opts.go) return { ok: true, ...base, kinds: lines, wait, stored, next: ready.length ? `Look at the counts, then call again with &go=1: it reads ${ready.join(", ")}, once.` : "Nothing can be read yet." };
  if (!ready.length) return { ok: false, ...base, refused: "No kind can be read yet. No ending was read.", kinds: lines };

  const ends = new Map(((await sql.query(`select r.venue, r.id, r.yes from bet_results r join unnest($1::text[], $2::text[]) as k(venue, id) on k.venue = r.venue and k.id = r.id`, args)) as Array<Side & { yes: boolean | null }>).map((r) => [`${r.venue}|${r.id}`, r.yes]));
  const called: Record<string, number> = {}, rows = settled.filter((b) => ready.includes(b.kind)).flatMap((b): BuyRow[] => {
    let paid = 0;
    for (const l of b.legs) { const yes = ends.get(`${l.venue}|${l.id}`); if (yes == null) { called[b.kind] = (called[b.kind] ?? 0) + 1; return []; } paid += (l.side === "yes") === yes ? 1 : 0; }
    const { part: _part, legs: _legs, sorts: _sorts, ...row } = b;
    return [{ ...row, paid }];
  });
  const order = (m: MapOut) => ({ kinds: Object.fromEntries(m.kinds.map((k) => [k.kind, k])), cells: Object.fromEntries(m.cells.map((c) => [`${c.kind}|${c.cut}|${c.cell}`, c])), faults: m.faults.map((c) => `${c.kind}|${c.cut}|${c.cell}`) });
  const a = mapA(rows), differ = parts(order(a), order((opts.second ?? mapB)(rows)), "", 1e-9);
  if (differ.length) return { ok: false, ...base, refused: "The two programs do not agree. Nothing is kept.", differ: differ.slice(0, 40), kinds: lines };
  const answer = { registerId: MAP_ID, readAt: new Date(now).toISOString(), kinds: ready, counts: lines.filter((l) => l.ready), calledOff: called, map: a };
  await sql.query(`insert into kv (key, value, at) values ($1, $2::jsonb, now()) on conflict (key) do nothing`, [`${KEY}${today}`, JSON.stringify(answer)]);
  const [back] = (await sql.query(`select value from kv where key = $1`, [`${KEY}${today}`])) as Raw[];
  return { ok: true, ...base, stored: back ? (typeof back.value === "string" ? JSON.parse(back.value) : back.value) : null };
}
