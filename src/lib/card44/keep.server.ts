// card44: keeps every card as it was first shown, and hands old cards to the page. Two switches, both OFF until switched on: keeping
// (/api/jobs?mode=card-keep-on) and showing (?mode=card-find-on, which also turns keeping on). The half-hourly cards step calls
// keepCards() last. Stored rows only: no exchange is asked. No statement here names a result, a final score, or the price stored after
// a showing (keep.server.test.ts). bet_shown, the record the judges read, is only read and never changed.
//
// IMPORTS: relative ".ts" paths, so the node test runs this file.
import type { Sql } from "../db.ts";
import { hasColumn } from "../game-start.server.ts";
import { readSwitch, setSwitch } from "../kpm156/reading.server.ts";
import type { Card } from "../kpm157/card.ts";
import type { CardsView } from "../kpm157/store.server.ts";
import { GROUPS, KINDS_OF, type Group } from "./ids.ts";
import { MOST_TURNS, turnOf, type First, type Kept, type Old, type Turn } from "./keep.ts";
import { sectionsOf } from "./more.ts";

export const KEEP_SWITCH = "card44-keep", FIND_SWITCH = "card44-find";
/** Cards copied in one run, and old cards on one page. */
const COPY = 300;
export const PAGE = 10;
const table = (sql: Sql) => hasColumn(sql, "card_kept", "turns").catch(() => false);
const json = <T,>(v: unknown): T => (typeof v === "string" ? JSON.parse(v) : v) as T;
const iso = (x: unknown) => new Date(x as string).toISOString();

export async function setKeep(sql: Sql, on: boolean) {
  if (on && !(await table(sql))) return { ok: false, on: false, note: "migration 0423 has not run" };
  return { ok: true, ...(await setSwitch(sql, KEEP_SWITCH, on)) };
}
export async function setFind(sql: Sql, on: boolean) {
  if (on) { const k = await setKeep(sql, true); if (!k.ok) return k; }
  return { ok: true, ...(await setSwitch(sql, FIND_SWITCH, on)) };
}
/** The page's picture with the mark that old cards can be looked for; as it came while the switch is off. */
export async function withFind(sql: Sql, view: CardsView): Promise<CardsView> {
  return (await readSwitch(sql, FIND_SWITCH)).on ? { ...view, find: true } : view;
}

/** The four lines and the figures of a card's first showing, as bet_shown holds them. */
const COPIED = `insert into card_kept (venue, id, side, kind, first_at, day, unit_day, ends_at, first)
  select s.venue, s.id, s.side, s.kind, s.first_at, s.day, s.unit_day, s.ends_at, jsonb_build_object('state', s.words->'state', 'note', s.words->'note', 'what', s.words->'what', 'pay', s.words->'pay', 'amount', s.words->'amount', 'why', s.words->'why', 'part', s.words->'part',
    'price', s.price, 'limit', s.limit_price, 'shares', s.shares, 'cost', s.cost, 'win', s.words->'win', 'priceAt', s.price_at)
  from bet_shown s where s.what = 'card' and not exists (select 1 from card_kept k where k.venue = s.venue and k.id = s.id and k.side = s.side and k.kind = s.kind)
  order by s.first_at limit ${COPY} on conflict do nothing returning id`;
const keyOf = (c: { venue: string; id: string; side: string; kind: string }) => `${c.venue}|${c.id}|${c.side}|${c.kind}`;
const LOOKS = ["easy", "ends", "winter", "know"] as const;

export type KeepRun = { on: boolean; copied: number; withMore: number; turns: number; note?: string };
/** One run. `view`: what a page shows now; read fresh when not handed in. */
export async function keepCards(sql: Sql, now = Date.now(), view?: CardsView | null): Promise<KeepRun> {
  const none = { copied: 0, withMore: 0, turns: 0 };
  if (!(await readSwitch(sql, KEEP_SWITCH)).on) return { on: false, ...none };
  if (!(await table(sql))) return { on: true, ...none, note: "migration 0423 has not run" };
  const copied = ((await sql.query(COPIED)) as unknown[]).length;
  const v = view === undefined ? await (await import("../kpm157/store.server.ts")).readView(sql, now) : view;
  const cards = [...new Map([...(v?.cards ?? []), ...(v?.past ?? [])].map((c) => [keyOf(c), c])).values()];
  if (!v || !cards.length) return { on: true, ...none, copied };
  const held = (await sql.query(`select k.venue, k.id, k.side, k.kind, k.first_at, k.first, k.more is null as bare, k.turns from card_kept k join jsonb_to_recordset($1::jsonb) as x(venue text, id text, side text, kind text) on x.venue = k.venue and x.id = k.id and x.side = k.side and x.kind = k.kind`, [JSON.stringify(cards.map(({ venue, id, side, kind }) => ({ venue, id, side, kind })))])) as Array<Record<string, unknown> & { venue: string; id: string; side: string; kind: string; bare: boolean }>;
  const by = new Map(held.map((h) => [keyOf(h), h])), at = new Date(now).toISOString();
  const more: object[] = [], turns: object[] = [];
  for (const c of cards) {
    const h = by.get(keyOf(c));
    if (!h) continue;
    const first = json<First>(h.first), key = { venue: c.venue, id: c.id, side: c.side, kind: c.kind };
    if (h.bare) {
      const was = { ...c, state: first.state as Card["state"], stateWhy: null }, exact = c.price === first.price && first.priceAt != null && Date.parse(c.priceAt) === Date.parse(first.priceAt);
      // Said as of the first showing ("less than two days", "tonight").
      more.push({ ...key, more: { exact, on: LOOKS.filter((k) => v[k] === true), parts: sectionsOf(was, v, Date.parse(iso(h.first_at))) } satisfies Kept });
    }
    const t = turnOf(first, json<Turn[]>(h.turns) ?? [], c, at);
    if (t) turns.push({ ...key, turn: [t] });
  }
  const ON = "k.venue = x.venue and k.id = x.id and k.side = x.side and k.kind = x.kind";
  // Each of the two can only fill what is empty or add at the end: nothing that stands is written over.
  if (more.length) await sql.query(`update card_kept k set more = x.more, more_at = $2::timestamptz from jsonb_to_recordset($1::jsonb) as x(venue text, id text, side text, kind text, more jsonb) where ${ON} and k.more is null`, [JSON.stringify(more), at]);
  if (turns.length) await sql.query(`update card_kept k set turns = k.turns || x.turn from jsonb_to_recordset($1::jsonb) as x(venue text, id text, side text, kind text, turn jsonb) where ${ON} and jsonb_array_length(k.turns) < ${MOST_TURNS} and coalesce(k.turns->-1->>'at', '') < $2`, [JSON.stringify(turns), at]);
  return { on: true, copied, withMore: more.length, turns: turns.length };
}

export type Ask = { group: Group | null; /** New York day of the first showing */ day: string | null; /** the last card of the page before */ after: { at: string; key: string } | null };
export type PastPage = { now: string; rows: Old[]; more: boolean };
/** Old cards, the newest first. Null while the switch is off. */
export async function pastPage(sql: Sql, ask: Ask, now = Date.now()): Promise<PastPage | null> {
  if (!(await readSwitch(sql, FIND_SWITCH)).on || !(await table(sql))) return null;
  const rows = (await sql.query(`select venue, id, side, kind, first_at, unit_day::text as unit_day, ends_at, first, more, turns from card_kept
      where ($1::text[] is null or kind = any($1::text[])) and ($2::date is null or day = $2::date) and ($3::timestamptz is null or (first_at, venue || '|' || id || '|' || side || '|' || kind) < ($3::timestamptz, $4::text))
      order by first_at desc, venue || '|' || id || '|' || side || '|' || kind desc limit ${PAGE + 1}`,
    [ask.group ? [...KINDS_OF[ask.group]] : null, ask.day, ask.after?.at ?? null, ask.after?.key ?? ""])) as Array<Record<string, unknown>>;
  return {
    now: new Date(now).toISOString(), more: rows.length > PAGE,
    rows: rows.slice(0, PAGE).map((r): Old => ({ venue: String(r.venue), id: String(r.id), side: r.side as Old["side"], kind: r.kind as Old["kind"], firstAt: iso(r.first_at), unitDay: r.unit_day == null ? null : String(r.unit_day).slice(0, 10), endsAt: r.ends_at == null ? null : iso(r.ends_at), first: json<First>(r.first), more: json<Kept | null>(r.more), turns: json<Turn[]>(r.turns) ?? [] })),
  };
}

export type CardCount = { cards: number; /** on a day after the last one its test takes */ late: number };
/** How many cards of each kind were ever shown: rows, and nothing about how any of them went. */
export async function cardCounts(sql: Sql): Promise<Record<Group, CardCount>> {
  const rows = (await sql.query(`select x.g, count(k.id)::int as cards, count(k.id) filter (where k.unit_day > x.by_day)::int as late from jsonb_to_recordset($1::jsonb) as x(g text, kinds jsonb, by_day date) left join card_kept k on x.kinds ? k.kind group by x.g`, [JSON.stringify(GROUPS.map((k) => ({ g: k.id, kinds: KINDS_OF[k.id as Group], by_day: k.parts[0].by })))])) as Array<{ g: Group; cards: number; late: number }>;
  return Object.fromEntries(rows.map((r) => [r.g, { cards: Number(r.cards), late: Number(r.late) }])) as Record<Group, CardCount>;
}

/** Counts only, for a builder: the switches, how many cards are kept and how whole. Not why cards were taken back. */
export async function keepStatus(sql: Sql) {
  const [keep, find, has] = [await readSwitch(sql, KEEP_SWITCH), await readSwitch(sql, FIND_SWITCH), await table(sql)];
  const note = "Counts of rows only. No result is read here.";
  if (!has) return { ok: true, keep, find, note: `migration 0423 has not run. ${note}` };
  const [r] = (await sql.query(`select (select count(*)::int from bet_shown where what = 'card') as cards_shown, count(*)::int as kept, count(more)::int as with_more, count(*) filter (where (more->>'exact')::boolean)::int as more_as_first_shown, coalesce(sum(jsonb_array_length(turns)), 0)::int as changes, min(first_at) as first, max(first_at) as last, pg_total_relation_size('card_kept')::float8 as bytes from card_kept`)) as Array<Record<string, unknown>>;
  return { ok: true, keep, find, ...r, byKind: await cardCounts(sql), note };
}
