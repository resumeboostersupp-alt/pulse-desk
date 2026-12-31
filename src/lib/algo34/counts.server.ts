// algo34: GET /api/jobs?mode=price-after-buy-counts, reads only (register 2026-12-31-algo34-price-after-buy-counts). Stored rows only:
// no exchange is asked, nothing is written, and no result of any contract is read. Of a BUY, lean or card of ours it reads WHEN a
// later price was stored, never the price (OWN_LATER_SQL); prices after a showing are read for controls only (CONTROL_LATER_SQL).
import type { Sql } from "../db.ts";
import { subjectOf } from "../bets-board.ts";
import { bookFacts, type StartBook } from "../game-start.ts";
import { hasColumn, startsFor } from "../game-start.server.ts";
import { asShutStore, SHUT_KEY } from "../shut-markets.ts";
import { controlsFor, COUNTS_ID, daysNeeded, decide, groupOf, kindOf, KINDS, laterOf, laterTime, moveOf, RULE, safeUntil, spreadOf, type Bet, type Group, type Kind, type Quoted, type Wait } from "./counts.ts";

const H = 3600_000, iso = (t: number) => new Date(t).toISOString(), time = (x: unknown) => (x == null ? null : new Date(x as string).toISOString());
/** bet_snaps is kept 30 hours; a showing older than this has lost its first price. */
const SNAPS_KEEP = 29.25 * H, MOST_MOMENTS = 12;

/** What was shown: the record as shown, and Best bets' own first 20, which that record leaves to it. No later price and no result. */
export const SHOWN_SQL = `select what, venue, id, side, kind, unit, subject, first_at as at, closes_at, starts_at from bet_shown`;
export const TOP_SQL = `select detail->>'reason' as reason, detail->'legs'->0->>'venue' as venue, detail->'legs'->0->>'id' as id, detail->'legs'->0->>'side' as side, detail->>'closesAt' as closes_at, min(made_at) as at
  from estimates where kind = 'best-bet' group by 1, 2, 3, 4, 5`;
const KEYS = `unnest($1::text[], $2::text[]) as k(venue, id)`;
export const LISTED_SQL = `select b.venue, b.id, b.event_id, b.event, b.category, b.closes_at from bets b join ${KEYS} on b.venue = k.venue and b.id = k.id`;
export const OWN_LATER_SQL = `select s.venue, s.id, s.at from bet_snaps s join ${KEYS} on s.venue = k.venue and s.id = k.id where s.bid is not null and s.ask is not null`;
/** Every two-sided price read around one showing, with the question it belongs to. */
export const AROUND_SQL = `select distinct on (s.id) s.venue, s.id, s.bid, s.ask, b.event_id, b.event, b.category, b.closes_at from bet_snaps s left join bets b on b.venue = s.venue and b.id = s.id
  where s.venue = $1 and s.at between $2::timestamptz and $3::timestamptz and s.bid > 0 and s.ask < 1 and s.ask >= s.bid order by s.id, abs(extract(epoch from s.at - $4::timestamptz))`;
export const CONTROL_LATER_SQL = `select s.venue, s.id, s.at, s.bid, s.ask from bet_snaps s join ${KEYS} on s.venue = k.venue and s.id = k.id where s.at between $3::timestamptz and $4::timestamptz and s.bid is not null and s.ask is not null`;

type Row = { kind: Kind; venue: string; id: string; side: string; unit: string; subject: string; at: number; closesAt: string | null; startsAt: string | null };
type Case = { kind: Kind; unit: string; at: number; rows: Row[] };
type Listed = { event: string; subject: string; closesAt: string | null };
const key = (r: { venue: string; id: string }) => `${r.venue}|${r.id}`;
const lists = (rows: ReadonlyArray<{ venue: string; id: string }>) => { const m = [...new Map(rows.map((r) => [key(r), r])).values()]; return [m.map((r) => r.venue), m.map((r) => r.id)]; };
type Raw = Record<string, unknown>;
const read = async (sql: Sql, q: string, args: unknown[] = []) => (await sql.query(q, args)) as Raw[];
const listedOf = (r: Raw): Listed => ({ event: String(r.event_id), subject: subjectOf(String(r.category ?? ""), String(r.event ?? "")), closesAt: time(r.closes_at) });
/** A question's name when its listing is gone: Kalshi's ticker holds it, Polymarket's id does not. */
const eventBy = (venue: string, id: string) => (venue === "kalshi" && id.includes("-") ? id.slice(0, id.lastIndexOf("-")) : `bet ${id}`);
const add = (m: Record<string, number>, k: string) => { m[k] = (m[k] ?? 0) + 1; };

export async function priceAfterCounts(sql: Sql, now = Date.now()) {
  if (!(await hasColumn(sql, "bet_shown", "got_at"))) return { ok: false as const, register: COUNTS_ID, note: "migration 0399 has not run" };
  const shown = await read(sql, SHOWN_SQL), top = await read(sql, TOP_SQL), notAsked: Record<string, number> = {}, notNamed: Record<string, number> = {};
  const [vs, is] = lists([...shown, ...top].filter((r) => r.venue && r.id).map((r) => ({ venue: String(r.venue), id: String(r.id) })));
  const listed = new Map((await read(sql, LISTED_SQL, [vs, is])).map((r) => [`${r.venue}|${r.id}`, listedOf(r)]));
  const eventOf = (venue: string, id: string) => listed.get(`${venue}|${id}`)?.event ?? eventBy(venue, id);
  const rows: Row[] = [], put = (what: string, r: Raw, k: string, unit: string) => {
    const kind = kindOf({ what, kind: k });
    if (kind === "pair" || kind == null) return add(kind == null ? notNamed : notAsked, `${what} ${k}`);
    rows.push({ kind, venue: String(r.venue), id: String(r.id), side: String(r.side), unit, subject: String(r.subject ?? ""), at: Date.parse(time(r.at)!), closesAt: time(r.closes_at), startsAt: time(r.starts_at) });
  };
  for (const r of shown) put(String(r.what), r, String(r.kind), String(r.unit));
  for (const r of top) if (r.venue && r.id) put("lean", r, `best-${r.reason}`, `best|${r.venue}|${eventOf(String(r.venue), String(r.id))}`);
  // One question is one case, at its first showing: the rows shown within that half hour.
  const by = new Map<string, Case>();
  for (const r of [...rows].sort((a, b) => a.at - b.at)) {
    const k = `${r.kind}|${r.unit}`, c = by.get(k);
    if (!c) by.set(k, { kind: r.kind, unit: r.unit, at: r.at, rows: [r] });
    else if (r.at - c.at < H / 2) c.rows.push(r);
  }
  const cases = [...by.values()], shut = asShutStore(await read(sql, `select value from kv where key = $1`, [SHUT_KEY]).then((r) => (typeof r[0]?.value === "string" ? JSON.parse(r[0].value) : r[0]?.value)).catch(() => null));

  // What our own cases have: times only.
  const recent = cases.filter((c) => now - c.at <= 2 * RULE.day.to), mine = recent.flatMap((c) => c.rows), ats = new Map<string, number[]>();
  for (const r of mine.length ? await read(sql, OWN_LATER_SQL, lists(mine)) : []) { const k = `${r.venue}|${r.id}`; ats.set(k, [...(ats.get(k) ?? []), Date.parse(time(r.at)!)]); }
  const books = new Map<string, StartBook>();
  const learn = async (ids: ReadonlyArray<{ venue: string; id: string }>) => { for (const v of ["kalshi", "polymarket"]) { const want = ids.filter((r) => r.venue === v && !books.has(key(r))).map((r) => r.id); if (want.length) { const b = await startsFor(sql, v, want); for (const id of want) books.set(`${v}|${id}`, b); } } };
  await learn(mine);
  const bet = (r: { venue: string; id: string }, l: Listed | undefined, more: { subject?: string; closesAt?: string | null; startsAt?: string | null } = {}): Bet => {
    const b = books.get(key(r));
    return { venue: r.venue, id: r.id, subject: more.subject || l?.subject || null, closesAt: more.closesAt ?? l?.closesAt ?? null, stated: [more.startsAt, ...((b && bookFacts(b, r.venue, r.id).stated) ?? [])], shutAt: shut[key(r)]?.at ?? null };
  };
  const ours = (r: Row) => bet(r, listed.get(key(r)), r);
  type Have = { over: number; cut: Record<string, number>; stored: number; notStored: number };
  const have = (kind: Kind, wait: Wait): Have => {
    const h: Have = { over: 0, cut: {}, stored: 0, notStored: 0 };
    for (const c of recent.filter((x) => x.kind === kind && now >= x.at + RULE[wait].to && (wait === "day" || now - x.at <= SNAPS_KEEP))) {
      h.over += 1;
      const said = c.rows.map((r) => laterOf(ours(r), ats.get(key(r)) ?? [], c.at, wait));
      if (said.some((x) => "at" in x)) h.stored += 1;
      else if (said.some((x) => "none" in x)) h.notStored += 1;
      else add(h.cut, (said[0] as { cut: string }).cut);
    }
    return h;
  };

  // The controls of the showings whose first price is still kept.
  const ourEvents = new Set([...shown, ...top].filter((r) => r.venue && r.id).map((r) => `${r.venue}|${eventOf(String(r.venue), String(r.id))}`)), ourBets = new Set(rows.map(key));
  // kpm171 (2026-12-31-kpm171-listings-that-leave): while its switch is on, what a listing that has left since was, from the log.
  const gone = await import("../kpm171/gone.server.ts").then((m) => m.goneFacts(sql));
  const groups: Group[] = [], tried = new Map<string, { cases: number; noFirstPrice: number; under2: number; with2: number }>(), looked = { hour: [0, 0], day: [0, 0] }, read1 = { hour: 0, day: 0 }, fromLog = { hour: 0, day: 0 }, fresh = () => ({ maybeDecided: 0, noLaterPrice: 0, listingGone: 0 }), left = { hour: fresh(), day: fresh() };
  for (const wait of ["day", "hour"] as const) {
    const due = recent.filter((c) => now >= c.at + RULE[wait].to && now - c.at <= SNAPS_KEEP), moments = [...new Set(due.map((c) => c.at))].sort((a, b) => b - a);
    looked[wait] = [Math.min(moments.length, MOST_MOMENTS), moments.length];
    for (const t of moments.slice(0, MOST_MOMENTS)) {
      const now1 = due.filter((c) => c.at === t), around = new Map<string, Quoted>();
      for (const venue of new Set(now1.flatMap((c) => c.rows.map((r) => r.venue)))) {
        const raw = await read(sql, AROUND_SQL, [venue, iso(t - RULE.before), iso(t + RULE.after), iso(t)]);
        // Only what could be a control or is ours needs its start looked up.
        const was = gone ? await gone(venue, raw.filter((r) => r.event_id == null).map((r) => String(r.id))) : new Map<string, Listed>();
        await learn(raw.filter((r) => r.event_id != null || was.has(String(r.id))).map((r) => ({ venue, id: String(r.id) })));
        read1[wait] += raw.length;
        for (const r of raw) {
          if (r.event_id == null && was.has(String(r.id))) fromLog[wait] += 1;
          else if (r.event_id == null && !ourBets.has(`${venue}|${r.id}`)) { left[wait].listingGone += 1; continue; }
          const l = r.event_id == null ? was.get(String(r.id)) : listedOf(r), id = { venue, id: String(r.id) };
          around.set(key(id), { ...bet(id, l), event: l?.event ?? eventBy(venue, id.id), bid: Number(r.bid), ask: Number(r.ask) });
        }
      }
      const all = [...around.values()].filter((q) => !ourBets.has(key(q)));
      const picked = now1.map((c) => {
        const tr = tried.get(`${c.kind}|${wait}`) ?? { cases: 0, noFirstPrice: 0, under2: 0, with2: 0 };
        tried.set(`${c.kind}|${wait}`, tr);
        const open = c.rows.filter((r) => { const s = safeUntil(ours(r)); return s.until != null && s.until > t + RULE[wait].from; });
        if (!open.length) return null;
        tr.cases += 1;
        const first = open.find((r) => around.has(key(r)));
        if (!first) { tr.noFirstPrice += 1; return null; }
        const q = around.get(key(first))!;
        return { c, tr, picks: controlsFor({ ...q, ...ours(first), event: eventOf(first.venue, first.id) }, all, t, wait, ourEvents) };
      }).filter((x) => x != null);
      const want = picked.flatMap((p) => p.picks), later = new Map<string, Array<{ at: number; bid: number; ask: number }>>();
      if (want.some((q) => ourBets.has(key(q)))) throw new Error("a BUY of ours was picked as a control");
      for (const r of want.length ? await read(sql, CONTROL_LATER_SQL, [...lists(want), iso(t + RULE[wait].from), iso(t + RULE[wait].to)]) : []) { const k = `${r.venue}|${r.id}`; later.set(k, [...(later.get(k) ?? []), { at: Date.parse(time(r.at)!), bid: Number(r.bid), ask: Number(r.ask) }]); }
      for (const { c, tr, picks } of picked) {
        const moves = picks.flatMap((q) => {
          const s = safeUntil(q), l = later.get(key(q)) ?? [], at = s.until == null ? null : laterTime(l.map((x) => x.at), t, wait, s.until);
          if (at == null) { left[wait].noLaterPrice += 1; return []; }
          const m = moveOf(q, l.find((x) => x.at === at)!);
          if (m == null) { left[wait].maybeDecided += 1; return []; }
          return [m];
        });
        const g = groupOf({ kind: c.kind, wait, unit: c.unit, shownAt: iso(t) }, moves);
        if (g) { groups.push({ ...g, sumSq: Math.round(g.sumSq * 1e4) / 1e4 }); tr.with2 += 1; } else tr.under2 += 1;
      }
    }
  }

  const today = iso(now).slice(0, 10), midnight = Date.parse(`${today}T00:00:00Z`), r1 = (x: number | null) => (x == null ? null : Math.round(x * 10) / 10);
  return {
    ok: true as const, register: COUNTS_ID, at: iso(now), readFrom: RULE.readFrom, readBy: RULE.readBy,
    kinds: KINDS.map(({ kind, name, main }) => {
      const own = cases.filter((c) => c.kind === kind), first = own.length ? Math.min(...own.map((c) => c.at)) : null;
      const last7 = own.filter((c) => c.at >= midnight - RULE.recentDays * 24 * H && c.at < midnight).length, aDay = last7 / RULE.recentDays;
      const h = { hour: have(kind, "hour"), day: have(kind, "day") }, t = { hour: tried.get(`${kind}|hour`) ?? null, day: tried.get(`${kind}|day`) ?? null };
      const s = spreadOf(groups.filter((g) => g.kind === kind && g.wait === main)), need = (sd: number | null) => (sd == null ? null : { "2 cents": daysNeeded(aDay, sd, 2), "1 cent": daysNeeded(aDay, sd, 1) });
      const m = h[main], tr = t[main], daysOfRows = first == null ? 0 : Math.floor((now - first) / (24 * H)), days = s.ofACase == null ? null : daysNeeded(aDay, s.ofACase, RULE.effect);
      return {
        kind, name, wait: main === "day" ? "one day" : "one hour", cases: own.length, rows: own.reduce((a, c) => a + c.rows.length, 0), firstShown: first == null ? null : iso(first), daysOfRows, newInLast7Days: last7, newADay: Math.round(aDay * 100) / 100,
        laterPrice: { oneHour: h.hour, oneDay: h.day }, controls: { oneHour: t.hour, oneDay: t.day },
        spread: { showings: s.groups, aControl: r1(s.one), aCase: r1(s.ofACase) },
        daysNeeded: { measured: need(s.ofACase), ifMovesAre7Cents: need(7 * Math.sqrt(1.2)), ifMovesAre10Cents: need(10 * Math.sqrt(1.2)) },
        decision: decide({ today, daysOfRows, groups: s.groups, days, stored: m.stored + m.notStored ? m.stored / (m.stored + m.notStored) : null, controlled: tr?.cases ? tr.with2 / tr.cases : null }),
      };
    }),
    notAsked, notNamed, controlsLeftOut: { oneHour: left.hour, oneDay: left.day }, listingsRead: { oneHour: read1.hour, oneDay: read1.day }, goneButKnownFromTheLog: { oneHour: fromLog.hour, oneDay: fromLog.day }, momentsRead: { oneHour: looked.hour, oneDay: looked.day }, groups,
    note: "Counts and times. No later price of a BUY, lean or card of ours is read, and no result. 'groups' holds only how far the moves of other bets lay apart; add several calls with research/algo34/pool.ts. 'listingGone' counts every stored price around every showing whose bet has left the list by the time of this call, hours later; it is a part of 'listingsRead', not of the bets picked to compare with.",
  };
}
