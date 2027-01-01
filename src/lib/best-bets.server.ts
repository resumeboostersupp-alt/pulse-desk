// The database side of "Best bets right now" (rules in best-bets.ts). NO OUTSIDE HOST: every figure is read from what
// other steps already stored:
//   bets, bet_rules      stored quotes, sizes, fee rates, settlement sources, closes, and the rule text of matched bets;
//   kv kalshi-series-sources   the sources Kalshi lists for a series, where a Kalshi rule names none (bets.server.ts);
//   bet_outside          each event's stored outside readings (bet-outside): the outside view is worked out from them;
//   bet_media            each event's stored media reading and stance balance (bet-media);
//   bet_snaps            the 30-hour price path of the most traded bets: what a quote's age can move;
//   kv related-gaps:*, bet-gaps-last   the sets the regular checks kept at live prices (bet-value.server.ts keptLocks).
// The picks step builds the list into the page's one stored picture (top-picks.server.ts); a page view reads that.
import type { Sql } from "./db.ts";
import { paysApart, storedTerms, type PairSide } from "./bet-terms.ts";
import { pointsOf } from "./pair-points.ts";
import { feePerShare } from "./bet-value.ts";
import { ruleMarks } from "./rule-marks.server.ts";
import { PAIR_APART_SEC, PAIR_FRESH_SQL, PAIR_HOURS } from "./bet-gap-sql.ts";
import { withHot, type HotQuote } from "./bets-board.ts";
import { rowStart } from "./game-start.ts";
import type { BetRow } from "./top-picks.ts";
import type { OutsideSummary } from "./bet-outside/outside-read.ts";
import type { MediaRead } from "./bet-media/read.ts";
import { BEST_DONE_KEY, BEST_KIND, badgeOf, bestPickRows, bestSnapshotDue, gradeBestPick, legsToGrade, reasonRecords, type BestOutcome, type BestPickDetail, type BestRecordRow, type ReasonRecord } from "./best-bets-record.ts";
import { BEST_BETS_RULE, SERIES_SOURCES_KEY, buildBestBets, newerLine, withSeriesSource, type SeriesSources, type BestBetsInput, type BestBetsPart, type Fact, type LockIn, type MediaIn, type OutsideIn, type PairIn, type VenueId } from "./best-bets.ts";

const num = (x: unknown): number | null => (x == null || x === "" || !Number.isFinite(Number(x)) ? null : Number(x));
const iso = (x: unknown): string | null => {
  if (x == null || x === "") return null;
  const t = x instanceof Date ? x.getTime() : Date.parse(String(x));
  return Number.isFinite(t) ? new Date(t).toISOString() : null;
};
const asJson = <T,>(v: unknown): T | null => {
  try {
    return (typeof v === "string" ? JSON.parse(v) : v) as T;
  } catch {
    return null;
  }
};

const COLS = (a: string, r: string, p = "") =>
  `${a}.venue as ${p}venue, ${a}.id as ${p}id, ${a}.event_id as ${p}event_id, ${a}.event as ${p}event, ${a}.outcome as ${p}outcome, ${a}.exclusive as ${p}exclusive, ${a}.price as ${p}price, ${a}.bid as ${p}bid, ${a}.ask as ${p}ask, ${a}.bid_size as ${p}bid_size, ${a}.ask_size as ${p}ask_size, ${a}.fee_rate as ${p}fee_rate, ${a}.settles as ${p}settles, ${a}.closes_at as ${p}closes_at, ${a}.seen_at as ${p}seen_at, ${a}.url as ${p}url, ${a}.change_day as ${p}change_day, ${a}.volume_day as ${p}volume_day, coalesce(${r}.rule, '') as ${p}rule, to_jsonb(${r})->'terms' as ${p}terms`;

/** A listing as the rule comparison reads it (bet-terms.ts pairParts): its kept terms, else the start of its rule. */
const sideOf = (r: Record<string, unknown>, p = ""): PairSide => ({ terms: storedTerms(String(r[`${p}venue`]), String(r[`${p}rule`] ?? ""), r[`${p}terms`]), closesAt: iso(r[`${p}closes_at`]), event: String(r[`${p}event`] ?? ""), outcome: String(r[`${p}outcome`] ?? ""), rule: String(r[`${p}rule`] ?? "") });

function rawFact(r: Record<string, unknown>, p = ""): Fact {
  const venue: VenueId = r[`${p}venue`] === "polymarket" ? "polymarket" : "kalshi";
  const price = num(r[`${p}price`]);
  const vol = num(r[`${p}volume_day`]) ?? 0;
  return {
    venue,
    id: String(r[`${p}id`]),
    eventId: String(r[`${p}event_id`] ?? ""),
    event: String(r[`${p}event`] ?? ""),
    outcome: String(r[`${p}outcome`] ?? ""),
    exclusive: r[`${p}exclusive`] === true,
    price,
    bid: num(r[`${p}bid`]),
    ask: num(r[`${p}ask`]),
    bidSize: num(r[`${p}bid_size`]),
    askSize: num(r[`${p}ask_size`]),
    feeRate: num(r[`${p}fee_rate`]),
    settles: String(r[`${p}settles`] ?? ""),
    rule: String(r[`${p}rule`] ?? ""),
    closesAt: iso(r[`${p}closes_at`]),
    seenAt: iso(r[`${p}seen_at`]),
    url: String(r[`${p}url`] ?? ""),
    changeDay: num(r[`${p}change_day`]),
    // bets-board.ts dollarsDay: Polymarket's figure as given, Kalshi's contracts at the price.
    dollarsDay: venue === "kalshi" ? Math.max(0, vol) * (price ?? 0.5) : Math.max(0, vol),
    volumeDay: num(r[`${p}volume_day`]),
  };
}

/** Every question listed once on each exchange with both quotes fresh (the gap scanner's rule), most traded first. */
export const BEST_PAIRS_SQL = `with one as (select match_key from bets where match_key <> '' and closes_at > now() group by match_key
    having count(*) filter (where venue = 'kalshi') = 1 and count(*) filter (where venue = 'polymarket') = 1 and count(*) = 2)
  select one.match_key, ${COLS("k", "kr", "k_")}, ${COLS("p", "pr", "p_")}
  from one join bets k on k.match_key = one.match_key and k.venue = 'kalshi' join bets p on p.match_key = one.match_key and p.venue = 'polymarket'
    left join bet_rules kr on kr.venue = k.venue and kr.id = k.id left join bet_rules pr on pr.venue = p.venue and pr.id = p.id
  where ${PAIR_FRESH_SQL}
  order by (k.volume_day + p.volume_day) desc limit 600`;

/** kpm156: the same without the freshness rule, which version 2 applies to the newest prices held instead. */
const ANY_PAIRS_SQL = BEST_PAIRS_SQL.replace(PAIR_FRESH_SQL, "k.seen_at > now() - interval '2 days' and p.seen_at > now() - interval '2 days'");

const FACTS_SQL = `select ${COLS("b", "r")} from unnest($1::text[], $2::text[]) as x(venue, id) join bets b on b.venue = x.venue and b.id = x.id left join bet_rules r on r.venue = b.venue and r.id = b.id where b.closes_at is null or b.closes_at > now()`;

/** Listings that moved 5 points or more in a day, or whose event has a stored stance, read in the last two hours. */
const MOVED_SQL = `select ${COLS("b", "r")} from bets b left join bet_rules r on r.venue = b.venue and r.id = b.id
  where b.seen_at > now() - interval '2 hours' and b.closes_at > now() + interval '1 hour' and b.price is not null and b.bid > 0 and b.ask < 1 and b.ask > b.bid and b.ask - b.bid <= ${BEST_BETS_RULE.maxSpread}
    and b.volume_day > 0 and b.change_day is not null
    and (abs(b.change_day) >= ${BEST_BETS_RULE.moveNoNews} or (abs(b.change_day) < ${BEST_BETS_RULE.flat} and exists (select 1 from bet_media m where m.venue = b.venue and m.event_id = b.event_id and m.read->>'state' = 'coverage' and jsonb_typeof(m.read->'stance') = 'array')))
  order by b.volume_day desc limit 600`;

/** How many set-aside pairs the stored picture lists (the widest first). */
export const SET_ASIDE_KEPT = 120;

async function safe<T>(p: Promise<T>, d: T): Promise<T> {
  try {
    return await p;
  } catch {
    return d;
  }
}

/** The stored facts of the listings named, open ones only, by "venue|id", each Kalshi listing with its series' source (kpm5: the one read behind every rule check). */
export async function storedFacts(sql: Sql, keys: ReadonlyArray<readonly [string, string]>): Promise<Map<string, Fact & { side: PairSide }>> {
  const list = keys.slice(0, 4000);
  if (!list.length) return new Map();
  const [rows, series] = await Promise.all([sql.query(FACTS_SQL, [list.map((x) => x[0]), list.map((x) => x[1])]) as Promise<Array<Record<string, unknown>>>, seriesSources(sql)]);
  return new Map(rows.map((r) => ({ ...withSeriesSource(rawFact(r), series), side: sideOf(r) })).map((f) => [`${f.venue}|${f.id}`, f]));
}
/** The settlement sources Kalshi lists for its series; null when none is stored or the read failed. */
export const seriesSources = (sql: Sql): Promise<SeriesSources | null> =>
  safe((sql.query(`select value from kv where key = $1`, [SERIES_SOURCES_KEY]) as Promise<Array<Record<string, unknown>>>).then((r) => asJson<SeriesSources>(r[0]?.value) ?? null), null as SeriesSources | null);

/** kpm156: what version 2 of the outside view lays over the same stored rows. Absent: version 1, as it always was. */
export type NewestIn = { reads: ReadonlyMap<string, HotQuote>; pick: NonNullable<BestBetsInput["newest"]>["pick"]; /** kpm196: version 3's way to join. */ join?: NonNullable<BestBetsInput["newest"]>["join"]; /** `oldPair`: whether version 1's own reader sets this listing beside the other exchange's. */ seen?: (x: Parameters<NonNullable<NonNullable<BestBetsInput["newest"]>["seen"]>>[0] & { oldPair: boolean }) => void; /** kpm164: told, never asked: the pairs and kept sets the list was made from, and each listing it named in another's row. */ made?: (x: { pairs: readonly PairIn[]; locks: readonly LockIn[] }) => void; twin?: NonNullable<BestBetsInput["newest"]>["twin"] };
const together = (a: string | null, b: string | null, now: number): boolean => {
  const [x, y] = [Date.parse(a ?? ""), Date.parse(b ?? "")];
  return now - x < PAIR_HOURS * 3600_000 && now - y < PAIR_HOURS * 3600_000 && Math.abs(x - y) < PAIR_APART_SEC * 1000;
};
/** The list from stored rows only. `flags` are the ranked reference rows the picks step has just built. Never throws for a missing table. */
export async function buildBest(sql: Sql, flags: readonly BetRow[], now: number, two?: NewestIn): Promise<BestBetsPart> {
  type Row = Record<string, unknown>;
  const [pairRows, outsideRows, movedRows, locks] = await Promise.all([
    safe(sql.query(two ? ANY_PAIRS_SQL : BEST_PAIRS_SQL) as Promise<Row[]>, null as Row[] | null),
    safe(sql.query(`select venue, event_id, read from bet_outside where read->>'state' = 'same' limit 2000`) as Promise<Row[]>, [] as Row[]),
    safe(sql.query(MOVED_SQL) as Promise<Row[]>, [] as Row[]),
    safe(import("./bet-value.server.ts").then(async (m) => (await import("./bet-value.ts")).provenLocks(await m.keptLocks(sql, now))), [] as LockIn[]),
  ]);
  // Kalshi's series sources, where the listing's own rule names none (bets.server.ts readSeriesSources).
  const series = await seriesSources(sql);
  const factOf = (r: Record<string, unknown>, p = "") => {
    const f = withSeriesSource(rawFact(r, p), series);
    return two ? withHot([f], two.reads)[0] : f;
  };
  // Version 2 keeps the same rule for two prices set side by side (12 hours, and 2 of each other), on the newest ones held.
  const oldPairs = new Set(two ? (pairRows ?? []).filter((r) => together(iso(r.k_seen_at), iso(r.p_seen_at), now)).flatMap((r) => [`kalshi|${r.k_id}`, `polymarket|${r.p_id}`]) : []);
  const pairs: PairIn[] = (pairRows ?? []).filter((r) => !two || together(factOf(r, "k_").seenAt, factOf(r, "p_").seenAt, now)).map((r) => ({ key: String(r.match_key), kalshi: factOf(r, "k_"), polymarket: factOf(r, "p_"), pays: paysApart(sideOf(r, "k_"), sideOf(r, "p_")), points: pointsOf(sideOf(r, "k_"), sideOf(r, "p_")) }));
  const outside: OutsideIn[] = [];
  for (const r of outsideRows) {
    const read = asJson<OutsideSummary>(r.read);
    if (read && read.v === 1 && Array.isArray(read.rows)) outside.push({ venue: r.venue === "polymarket" ? "polymarket" : "kalshi", eventId: String(r.event_id), read });
  }
  const moved = movedRows.map((r) => factOf(r));
  const facts = new Map<string, Fact>();
  for (const p of pairs) {
    facts.set(`kalshi|${p.kalshi.id}`, p.kalshi);
    facts.set(`polymarket|${p.polymarket.id}`, p.polymarket);
  }
  for (const f of moved) facts.set(`${f.venue}|${f.id}`, f);
  // The listings the outside readings and the model flags name, where not already read.
  const want = new Map<string, [string, string]>();
  for (const o of outside) for (const row of o.read.rows) if (row.relation === "same") for (const x of row.pairs) if (!facts.has(`${o.venue}|${x.outcomeId}`)) want.set(`${o.venue}|${x.outcomeId}`, [o.venue, x.outcomeId]);
  for (const f of flags) if ((f.band === "A" || f.band === "B") && !facts.has(`${f.venue}|${f.id}`)) want.set(`${f.venue}|${f.id}`, [f.venue, f.id]);
  if (want.size) {
    const list = [...want.values()].slice(0, 4000);
    for (const r of await safe(sql.query(FACTS_SQL, [list.map((x) => x[0]), list.map((x) => x[1])]) as Promise<Row[]>, [] as Row[])) {
      const f = factOf(r);
      facts.set(`${f.venue}|${f.id}`, f);
    }
  }
  // The media reading of each moved listing's event: its state, the week's count and the stance balance.
  const media = new Map<string, MediaIn>();
  const events = [...new Map(moved.map((f) => [`${f.venue}|${f.eventId || f.id}`, [f.venue, f.eventId || f.id] as const])).values()];
  if (events.length) {
    for (const r of await safe(sql.query(`select m.venue, m.event_id, m.read, m.at from bet_media m join unnest($1::text[], $2::text[]) as k(venue, event_id) on m.venue = k.venue and m.event_id = k.event_id`, [events.map((e) => e[0]), events.map((e) => e[1])]) as Promise<Row[]>, [] as Row[])) {
      const read = asJson<MediaRead>(r.read);
      if (!read || read.v !== 1) continue;
      media.set(`${r.venue}|${r.event_id}`, { state: read.state, n7: Number(read.n7) || 0, stance: (read.stance ?? []).map((s) => ({ outcomeId: s.outcomeId ?? null, balance: s.balance })), at: r.at == null ? null : new Date(r.at as string).toISOString() });
    }
  }
  // What each listing's stored price path did, for the age allowance. The list's own snaps only (src 'list'): the hot
  // job's extra reads (betsnext2) would change which lines the kept record holds, so they are left out here.
  const paths = new Map<string, Array<[number, number]>>();
  const ids = [...facts.values()].slice(0, 3000);
  if (ids.length) {
    for (const r of await safe(sql.query(`select s.venue, s.id, extract(epoch from s.at) * 1000 as t, s.price from bet_snaps s join unnest($1::text[], $2::text[]) as k(venue, id) on s.venue = k.venue and s.id = k.id where s.price is not null and s.src = 'list' and s.at > now() - interval '13 hours' order by s.at`, [ids.map((f) => f.venue), ids.map((f) => f.id)]) as Promise<Row[]>, [] as Row[])) {
      const t = num(r.t);
      const v = num(r.price);
      if (t == null || v == null) continue;
      const k = `${r.venue}|${r.id}`;
      const list = paths.get(k);
      if (list) list.push([t, v]);
      else paths.set(k, [[t, v]]);
    }
  }
  two?.made?.({ pairs, locks });
  const part = buildBestBets({ pairs, flags, outside, moved, media, locks, facts, paths, ...(two ? { newest: { pick: two.pick, ...(two.join ? { join: two.join } : {}), ...(two.twin ? { twin: two.twin } : {}), ...(two.seen ? { seen: (x) => two.seen!({ ...x, oldPair: oldPairs.has(`${x.f.venue}|${x.f.id}`) }) } : {}) } } : {}) }, now);
  // The picture keeps the widest set-aside pairs; the header carries the count of all of them.
  const marks = await ruleMarks(sql, part.rows.flatMap((r) => [r.leg, ...(r.second ? [r.second] : [])]));
  // kpm151: the outside view reads the day's first chance and the list's own price; where the site already held newer ones
  // the row says what they leave of its gap. Nothing here moves, adds or drops a row, or enters its record.
  const hot = !two && part.rows.some((r) => r.reason.type === "outside-view") ? await import("./bets-board.server.ts").then((m) => m.newestReads(sql)).catch(() => null) : null;
  const refOnly = (venue: string, id: string) => {
    const same = outside.flatMap((o) => (o.venue === venue ? o.read.rows.filter((x) => x.relation === "same" && x.pairs.some((p) => p.outcomeId === id)) : []));
    return same.length > 0 && same.every((x) => x.kind === "reference");
  };
  const newerOf = (r: (typeof part.rows)[number]): string | null => {
    if (r.reason.type !== "outside-view") return null;
    const { venue, id, side, quoteAt } = r.leg, q = hot?.get(`${venue}|${id}`);
    const paid = !q ? null : side === "yes" ? q.ask : q.bid == null ? null : 1 - q.bid;
    const ref = refOnly(venue, id) ? flags.find((f) => f.venue === venue && f.id === id && f.side && f.chance != null && f.asOf) : undefined;
    return newerLine({ implied: r.implied ?? null, cost: r.cost, quoteAt }, {
      price: q && paid != null && paid > 0 && paid < 1 ? { cost: paid + feePerShare(venue, paid, r.leg.feeRate), at: q.at } : null,
      chance: ref ? { p: ref.side === side ? ref.chance! : 1 - ref.chance!, at: ref.asOf! } : null,
    }, now);
  };
  const rows = part.rows.map((x) => {
    const said = newerOf(x), r = said ? { ...x, newerLine: said } : x;
    const legs = [r.leg, ...(r.second ? [r.second] : [])];
    const clash = [...new Set(legs.flatMap((l) => marks.get(`${l.venue}|${l.id}`)?.clash ?? []))];
    const starts = legs.filter((l) => marks.get(`${l.venue}|${l.id}`)?.starts).map((l) => l.venue);
    const until = r.setLegs.length || r.second ? undefined : marks.get(`${r.leg.venue}|${r.leg.id}`)?.until;
    return clash.length || starts.length ? { ...r, ...(until ? { until } : {}), ...(clash.length ? { clash } : {}), ...(starts.length ? { starts } : {}) } : r;
  });
  const kept = { ...part, rows, setAside: part.setAside.slice(0, SET_ASIDE_KEPT) };
  return pairRows == null ? { ...kept, note: "The matched questions could not be read just now, so no lock-in or price saving is listed." } : kept;
}

/** The facts the bet drawer needs for one listing: its event's outcomes with price, bid and ask, most likely first. */
export async function drawerEvent(sql: Sql, venue: VenueId, id: string): Promise<{ venue: VenueId; eventId: string; title: string; category: string; closesAt: string | null; outcomes: Array<{ id: string; label: string; price: number | null; bid: number | null; ask: number | null; exclusive: boolean }> } | null> {
  const [head] = (await sql.query(`select id, event_id, event, category, closes_at from bets where venue = $1 and id = $2`, [venue, id])) as Array<Record<string, unknown>>;
  if (!head) return null;
  const eventId = String(head.event_id || head.id);
  const all = (await sql.query(`select id, outcome, event, price, bid, ask, exclusive from bets where venue = $1 and (event_id = $2 or id = $2) order by price desc nulls last, id limit 40`, [venue, eventId])) as Array<Record<string, unknown>>;
  return { venue, eventId, title: String(head.event), category: String(head.category ?? ""), closesAt: iso(head.closes_at), outcomes: all.map((o) => ({ id: String(o.id), label: String(o.outcome || o.event), price: num(o.price), bid: num(o.bid), ask: num(o.ask), exclusive: o.exclusive === true })) };
}

// ------------------------------------------------------------------ the forward record (stage B)

async function kvGet<T>(sql: Sql, key: string): Promise<{ value: T | null } | null> {
  const rows = (await sql.query(`select value from kv where key = $1`, [key])) as Array<{ value: unknown }>;
  return rows.length ? { value: asJson<T>(rows[0].value) } : null;
}
async function kvSet(sql: Sql, key: string, value: unknown): Promise<void> {
  await sql.query(`insert into kv (key, value, at) values ($1, $2::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`, [key, JSON.stringify(value)]);
}

/** Today's top rows, written once (estimates kind "best-bet"; on conflict do nothing: a row is never edited). */
export async function writeBestPicks(sql: Sql, part: BestBetsPart | undefined, now: number): Promise<{ wrote: number; day: string | null }> {
  if (!part || part.note) return { wrote: 0, day: null }; // A list that could not be read is not a day's list.
  const done = (await kvGet<{ day: string }>(sql, BEST_DONE_KEY))?.value?.day ?? null;
  const day = bestSnapshotDue(now, done);
  if (!day) return { wrote: 0, day: null };
  const rows = bestPickRows(part, day, now);
  let wrote = 0;
  if (rows.length) {
    // "first" is settled by the database at insert time: no earlier row with this subject.
    wrote = ((await sql.query(
      `insert into estimates (kind, subject, slot, due_at, quoted, detail)
       select $1, x.subject, x.slot, x.due::timestamptz, x.quoted, x.detail || jsonb_build_object('first', not exists (select 1 from estimates e where e.kind = $1 and e.subject = x.subject))
       from jsonb_to_recordset($2::jsonb) as x(subject text, slot text, due text, quoted float8, detail jsonb)
       on conflict (kind, subject, slot) do nothing returning subject`,
      [BEST_KIND, JSON.stringify(rows)],
    )) as unknown[]).length;
  }
  // The day is marked done even with no row: the record is the list as it stood, empty or not.
  await kvSet(sql, BEST_DONE_KEY, { day, at: new Date(now).toISOString(), rows: rows.length });
  return { wrote, day };
}

/** Written rows whose bets have closed, against the stored results. A row is graded once and never regraded. */
export async function gradeBestPicks(sql: Sql): Promise<number> {
  const due = (await sql.query(`select id, detail, due_at < now() - interval '30 days' as late from estimates where kind = $1 and graded_at is null and due_at < now() order by due_at limit 500`, [BEST_KIND])) as Array<Record<string, unknown>>;
  if (!due.length) return 0;
  const details = due.map((r) => ({ id: r.id, late: r.late === true, d: asJson<BestPickDetail>(r.detail) })).filter((x): x is { id: unknown; late: boolean; d: BestPickDetail } => !!x.d && x.d.v === 1);
  const want = [...new Map(details.flatMap((x) => legsToGrade(x.d)).map((l) => [`${l.venue}|${l.id}`, l])).values()];
  const results = new Map<string, boolean | null>();
  if (want.length) {
    for (const r of (await sql.query(`select r.venue, r.id, r.yes from bet_results r join unnest($1::text[], $2::text[]) as k(venue, id) on r.venue = k.venue and r.id = k.id`, [want.map((l) => l.venue), want.map((l) => l.id)])) as Array<Record<string, unknown>>) {
      // A stored row with no yes/no is the exchange saying it will not settle either way only once it is final; until the row is late it is read as "not yet".
      results.set(`${r.venue}|${r.id}`, r.yes == null ? null : r.yes === true);
    }
  }
  let n = 0;
  for (const x of details) {
    const g = gradeBestPick(x.d, (venue, id) => {
      const v = results.get(`${venue}|${id}`);
      return v === null ? (x.late ? null : undefined) : v;
    }, x.late);
    if (g.state === "wait") continue;
    const outcome = g.state === "void" ? { void: true, reason: g.reason } : g.outcome;
    await sql.query(`update estimates set graded_at = now(), hit = $2, outcome = $3::jsonb where id = $1 and graded_at is null`, [x.id, g.state === "void" ? null : g.outcome.hit, JSON.stringify(outcome)]);
    n += 1;
  }
  return n;
}

/** Each reason's record from every written row. */
export async function bestRecords(sql: Sql, now: number): Promise<ReasonRecord[]> {
  const rows = (await sql.query(`select subject, slot, made_at, detail, graded_at is not null as graded, to_char(graded_at at time zone 'UTC', 'YYYY-MM-DD') as graded_on, outcome from estimates where kind = $1 order by slot, subject limit 20000`, [BEST_KIND])) as Array<Record<string, unknown>>;
  const out: BestRecordRow[] = [];
  const { newestLines } = await import("./game-start.server.ts");
  const lines = await newestLines(sql).catch(() => new Map<string, string>());
  for (const r of rows) {
    const detail = asJson<BestPickDetail & { first?: boolean }>(r.detail);
    if (!detail || detail.v !== 1) continue;
    const o = asJson<BestOutcome & { void?: boolean }>(r.outcome);
    out.push({ subject: String(r.subject), slot: String(r.slot), detail, first: detail.first === true, graded: r.graded === true, void: !!o?.void, outcome: o && !o.void ? o : null, gradedOn: typeof r.graded_on === "string" ? r.graded_on : null, start: rowStart([...(detail.legs ?? []), ...(detail.other ? [detail.other] : [])], Date.parse(iso(r.made_at) ?? ""), lines) });
  }
  return reasonRecords(out, new Date(now).toISOString().slice(0, 10));
}

const sideWord = (s: "yes" | "no") => (s === "yes" ? "Yes" : "No");

/** The list with each reason's record on it: every row carries its reason's badge, test and "have so far" line. */
export function withRecords(part: BestBetsPart, records: readonly ReasonRecord[]): BestBetsPart {
  const by = new Map(records.map((r) => [r.type, r]));
  const rows = part.rows.map((row) => {
    const rec = by.get(row.reason.type);
    if (!rec) return row;
    // Firm wording only once the reason's own registered test has passed, and never for a model lean.
    const firm = rec.state === "passed" && !row.lean;
    const lead = !firm ? row.lead : row.reason.type === "lock-in" ? "Lock-in" : row.reason.type === "price-saving" ? row.lead : `Bet ${sideWord(row.leg.side)} at ${(row.leg.price * 100).toFixed(1)}¢ or better`;
    return { ...row, lead, tested: { badge: row.lean && rec.state === "passed" ? ("Untested" as const) : badgeOf(rec.state), testId: rec.testId, record: rec.line } };
  });
  return { ...part, rows, records: records.map((r) => ({ type: r.type, testId: r.testId, state: r.state, judgeOn: r.judgeOn, written: r.written, first: r.first, graded: r.graded, voided: r.voided, hits: r.hits, hitRate: r.hitRate, mean: r.mean, se: r.se, line: r.line })) };
}
