// kpm191 (register 2027-01-01-kpm191-pairs-funnel): the stored side of funnel.ts, for /api/jobs?mode=pairs-funnel. Reads
// stored rows only: no exchange is asked, nothing is written, no ending of a bet is read, and the sealed record of the
// Best bets lock-ins (estimates, bet_results) is not named here. The wider joining (join.ts) is counted beside the site's
// own pairs and used by nothing else.
//
// IMPORTS: relative ".ts" paths, so the node test runs this file.
import type { Sql } from "../db.ts";
import { storedFacts } from "../best-bets.server.ts";
import { setAsideOf, type Fact } from "../best-bets.ts";
import { pairKind, pairParts, type PairSide } from "../bet-terms.ts";
import { pairAll, pointsOf } from "../pair-points.ts";
import { sameSource } from "../best-price.ts";
import { subjectOf } from "../bets-board.ts";
import { asPairQuotes, PAIR_QUOTES_KEY } from "../pair-quotes.ts";
import { countSteps, leaves, looksOf, passed, tally, worthOf, type FunnelPair, type Leg, type Snap } from "./funnel.ts";
import { askedOf, sameAsked, sameOutcome, sidesOf } from "./join.ts";

export const FUNNEL_ID = "2027-01-01-kpm191-pairs-funnel";
type Row = Record<string, unknown>;
const num = (x: unknown) => (x == null || !Number.isFinite(Number(x)) ? null : Number(x));
const ms = (x: unknown) => { const t = x == null ? NaN : new Date(x as string).getTime(); return Number.isFinite(t) ? t : null; };
const iso = (x: unknown) => { const t = ms(x); return t == null ? null : new Date(t).toISOString(); };
const parsed = (v: unknown): unknown => { try { return typeof v === "string" ? JSON.parse(v) : v; } catch { return null; } };
const cents = (x: number) => Math.round(x * 10000) / 100;
const mid = (l: readonly number[]) => { const s = [...l].sort((a, b) => a - b); return s.length ? s[Math.floor((s.length - 1) / 2)] : null; };
/** At most this many pairs of the wider joining are read in full; the count of all stands beside it. */
const MOST = 1500;
/** Pairs whose stored price history is read, the most traded first. */
const HISTORY = 400;

type Ev = { venue: string; eventId: string; title: string; closesAt: string | null; n: number };
/** Each open question of one exchange that reads as exactly one question of the other. Two that read alike on a side say nothing. */
export function joinQuestions(events: readonly Ev[]): Array<[Ev, Ev]> {
  const byKey = new Map<string, Ev[]>();
  const put = (k: string, e: Ev) => { const l = byKey.get(k); if (l) l.push(e); else byKey.set(k, [e]); };
  for (const e of events.filter((x) => x.venue === "polymarket")) {
    const g = sidesOf(e.title);
    if (g) for (const w of new Set(g.flatMap((s) => s.split(" ")).filter((x) => x.length > 2))) put(`game|${w}`, e);
    else { const a = askedOf(e.title, e.closesAt); if (a.words) put(`${a.words}|${a.year}|${a.day}`, e); }
  }
  const hits = new Map<Ev, Ev[]>(), back = new Map<Ev, number>();
  for (const k of events.filter((x) => x.venue === "kalshi")) {
    const g = sidesOf(k.title), a = g ? null : askedOf(k.title, k.closesAt);
    const near = g ? [...new Set(g.flatMap((s) => s.split(" ")).flatMap((w) => byKey.get(`game|${w}`) ?? []))] : a!.words ? (byKey.get(`${a!.words}|${a!.year}|${a!.day}`) ?? []) : [];
    const same = near.filter((p) => sameAsked(k, p));
    if (same.length) hits.set(k, same);
    for (const p of same) back.set(p, (back.get(p) ?? 0) + 1);
  }
  return [...hits].flatMap(([k, l]) => (l.length === 1 && back.get(l[0]) === 1 ? [[k, l[0]] as [Ev, Ev]] : []));
}

/** A spread kept under the plain name of its game ("wins the game by 2 or more goals") is another bet than who wins. */
const BY_MARGIN = /\bwins?\b[^.]{0,80}\bby (?:more than |over |at least )?\d/i;

export async function pairsFunnel(sql: Sql, now = Date.now()) {
  const q = <T = Row,>(text: string, args: unknown[] = []) => sql.query(text, args) as Promise<unknown> as Promise<T[]>;
  const notRead: string[] = [];
  const soft = async <T,>(name: string, p: Promise<T>, d: T): Promise<T> => p.catch(() => { notRead.push(name); return d; });
  const [evRows, siteRows] = await Promise.all([
    q(`select venue, event_id, event, max(category) as category, max(closes_at) as closes, count(*)::int as n from bets where closes_at > now() and venue in ('kalshi', 'polymarket') group by venue, event_id, event`),
    // The site's own pairs, as its boards make them: a key held once on each exchange.
    q<{ k: string; p: string }>(`select max(id) filter (where venue = 'kalshi') as k, max(id) filter (where venue = 'polymarket') as p from bets where match_key <> '' and closes_at > now()
      group by match_key having count(*) filter (where venue = 'kalshi') = 1 and count(*) filter (where venue = 'polymarket') = 1 and count(*) = 2`),
  ]);
  const events: Ev[] = evRows.map((r) => ({ venue: String(r.venue), eventId: String(r.event_id), title: String(r.event), closesAt: iso(r.closes), n: Number(r.n) }));
  const categories = new Map(evRows.filter((r) => r.venue === "kalshi").map((r) => [String(r.event_id), String(r.category ?? "")]));
  const joined = joinQuestions(events);
  const ids = [...new Set(joined.flatMap(([k, p]) => [`kalshi|${k.eventId}`, `polymarket|${p.eventId}`]))].map((x) => [x.slice(0, x.indexOf("|")), x.slice(x.indexOf("|") + 1)]);
  const legs = ids.length ? await q(`select b.venue, b.id, b.event_id, b.event, b.outcome, b.volume_day from unnest($1::text[], $2::text[]) as x(venue, event_id) join bets b on b.venue = x.venue and b.event_id = x.event_id where b.closes_at > now()`, [ids.map((x) => x[0]), ids.map((x) => x[1])]) : [];
  const byEvent = new Map<string, Row[]>();
  for (const r of legs) { const key = `${r.venue}|${r.event_id}|${r.event}`, l = byEvent.get(key); if (l) l.push(r); else byEvent.set(key, [r]); }
  const site = new Set(siteRows.map((r) => `${r.k}|${r.p}`));
  const wide: Array<{ k: string; p: string; vol: number }> = [];
  for (const [k, p] of joined) {
    const game = sidesOf(k.title) != null, ks = byEvent.get(`kalshi|${k.eventId}|${k.title}`) ?? [], ps = byEvent.get(`polymarket|${p.eventId}|${p.title}`) ?? [];
    for (const a of ks) {
      const hit = ps.filter((b) => sameOutcome(String(a.outcome), String(b.outcome), game));
      if (hit.length === 1 && ks.filter((c) => sameOutcome(String(c.outcome), String(hit[0].outcome), game)).length === 1 && !site.has(`${a.id}|${hit[0].id}`)) wide.push({ k: String(a.id), p: String(hit[0].id), vol: (num(a.volume_day) ?? 0) + (num(hit[0].volume_day) ?? 0) });
    }
  }
  wide.sort((a, b) => b.vol - a.vol || (a.k < b.k ? -1 : 1));
  const list = [...siteRows.slice(0, 500).map((r) => ({ k: r.k, p: r.p, by: "site" as const })), ...wide.slice(0, MOST).map((x) => ({ k: x.k, p: x.p, by: "wider" as const }))];

  const [facts, kv, newest] = await Promise.all([
    storedFacts(sql, list.flatMap((x): Array<[string, string]> => [["kalshi", x.k], ["polymarket", x.p]])),
    q<{ key: string; value: unknown }>(`select key, value from kv where key = any($1::text[])`, [[PAIR_QUOTES_KEY, "cash-rate", "bet-gaps-last", "related-gaps:all"]]),
    soft("newest stored price", q(`select distinct on (s.venue, s.id) s.venue, s.id, s.at, s.bid, s.ask from unnest($1::text[], $2::text[]) as x(venue, id) join bet_snaps s on s.venue = x.venue and s.id = x.id where s.at > now() - interval '3 hours' order by s.venue, s.id, s.at desc`, [list.flatMap(() => ["kalshi", "polymarket"]), list.flatMap((x) => [x.k, x.p])]), [] as Row[]),
  ]);
  const at = (key: string) => parsed(kv.find((r) => r.key === key)?.value);
  const pairQuotes = asPairQuotes(at(PAIR_QUOTES_KEY)), snaps = new Map(newest.map((r) => [`${r.venue}|${r.id}`, r]));
  const bills = num((at("cash-rate") as { rate?: unknown } | null)?.rate);
  /** The newest price held. A size is kept only with the price it was read with. */
  const legOf = (f: Fact): Leg => {
    let best: Leg = { bid: f.bid, ask: f.ask, bidSize: f.bidSize, askSize: f.askSize, feeRate: f.feeRate, at: ms(f.seenAt) };
    const s = snaps.get(`${f.venue}|${f.id}`), t = ms(s?.at);
    if (s && t != null && t > (best.at ?? 0)) best = { bid: num(s.bid), ask: num(s.ask), bidSize: null, askSize: null, feeRate: f.feeRate, at: t };
    const pq = f.venue === "kalshi" ? pairQuotes[f.id] : undefined, u = ms(pq?.at);
    return pq && u != null && u >= (best.at ?? 0) ? { bid: pq.bid, ask: pq.ask, bidSize: pq.bidSize, askSize: pq.askSize, feeRate: f.feeRate, at: u } : best;
  };
  const pairs: Array<FunnelPair & { k: string; p: string }> = [];
  let margin = 0;
  for (const x of list) {
    const k = facts.get(`kalshi|${x.k}`) as (Fact & { side: PairSide }) | undefined, p = facts.get(`polymarket|${x.p}`) as (Fact & { side: PairSide }) | undefined;
    if (!k || !p) continue;
    if (x.by === "wider" && sidesOf(k.event) && (BY_MARGIN.test(p.rule) || BY_MARGIN.test(k.rule))) { margin += 1; continue; }
    const parts = pairParts(k.side, p.side, sameSource), a = legOf(k), b = legOf(p), ends = [ms(k.closesAt), ms(p.closesAt)].filter((t): t is number => t != null);
    const aside = setAsideOf({ key: "", kalshi: { ...k, bid: a.bid, ask: a.ask }, polymarket: { ...p, bid: b.bid, ask: b.ask }, pays: parts.filter((d) => d.kind === "pays").map((d) => d.words), points: pointsOf(k.side, p.side) }, now);
    pairs.push({ k: x.k, p: x.p, by: x.by, kind: sidesOf(k.event) ? "a game" : subjectOf(categories.get(k.eventId) ?? "", k.event), name: `${k.event}: ${k.outcome}`, kalshi: a, polymarket: b, days: ends.length ? (Math.max(...ends) - now) / 86400_000 : null, refused: aside ? (aside.why === "dead book or too wide" ? "no live price on both, or too far apart" : aside.why) : null, differs: pairKind(pairAll(k.side, p.side, sameSource)) ?? null });
  }

  const history = pairs.slice(0, HISTORY);
  const past = await soft("price history", q(`select s.venue, s.id, s.at, s.bid, s.ask from unnest($1::text[], $2::text[]) as x(venue, id) join bet_snaps s on s.venue = x.venue and s.id = x.id where s.at > now() - interval '30 hours' order by s.at`, [history.flatMap(() => ["kalshi", "polymarket"]), history.flatMap((x) => [x.k, x.p])]), [] as Row[]);
  const path = new Map<string, Snap[]>();
  for (const r of past) { const key = `${r.venue}|${r.id}`, s = { at: ms(r.at)!, bid: num(r.bid), ask: num(r.ask) }, l = path.get(key); if (l) l.push(s); else path.set(key, [s]); }

  const told = (by: FunnelPair["by"]) => {
    const mine = pairs.filter((x) => x.by === by), kinds = [...new Set(mine.map((x) => x.kind))].sort();
    const under = mine.filter((x) => passed(x, now).underAfterFees), held = under.filter((x) => passed(x, now).freshTogether);
    const worth = held.map((x) => { const l = leaves(x.kalshi, x.polymarket)!, kSize = l.yesOn === "kalshi" ? x.kalshi.askSize : x.kalshi.bidSize; return { x, l, w: worthOf(l.after, x.days, bills, kSize) }; }).sort((a, b) => b.l.after - a.l.after);
    const looks = history.filter((x) => x.by === by).map((x) => looksOf(path.get(`kalshi|${x.k}`) ?? [], path.get(`polymarket|${x.p}`) ?? [], x.kalshi.feeRate, x.polymarket.feeRate));
    const sum = (f: (l: (typeof looks)[number]) => number) => looks.reduce((s, l) => s + f(l), 0);
    return {
      pairs: mine.length, questions: new Set(mine.map((x) => x.name.slice(0, x.name.lastIndexOf(": ")))).size,
      steps: countSteps(mine, now), byKind: Object.fromEntries(kinds.map((k) => [k, countSteps(mine.filter((x) => x.kind === k), now)])),
      refusedBecause: tally(mine.map((x) => x.refused)),
      // The questions the rule check accepts, to be read by eye: its words do not see every difference (research/kpm/round191.md).
      acceptedQuestions: tally(mine.filter((x) => x.refused == null).map((x) => x.name.slice(0, x.name.lastIndexOf(": ")))), wordsDiffer: tally(mine.map((x) => x.differs)),
      underNow: { withFreshPrices: worth.length, withOldPrices: under.length - held.length, overBills: worth.filter((z) => z.w.overBills).length, middleDollars: mid(worth.map((z) => z.w.dollars)), middleDays: mid(worth.flatMap((z) => (z.x.days == null ? [] : [z.x.days]))), largest: worth.slice(0, 8).map(({ x, l, w }) => ({ name: x.name.slice(0, 120), centsLeft: cents(l.after), pairs: w.pairs, dollars: Math.round(w.dollars * 100) / 100, outlay: Math.round(w.outlay * 100) / 100, days: x.days == null ? null : Math.round(x.days), yearlyPct: w.yearlyPct == null ? null : Math.round(w.yearlyPct * 100) / 100, refused: x.refused, differs: x.differs })) },
      looks30h: { pairsWithLooks: looks.filter((l) => l.looks > 0).length, looks: sum((l) => l.looks), under: sum((l) => l.under), withNextLook: sum((l) => l.withNext), stillUnderAtNext: sum((l) => l.still) },
    };
  };

  // What the regular check kept of its last live look: counts of its own answer, both books walked.
  const gaps = at("bet-gaps-last") as { cross?: Row[]; fields?: Row[]; ladders?: Row[]; paired?: unknown; gapped?: unknown; netted?: unknown; tooWide?: unknown; fieldsChecked?: unknown; laddersChecked?: unknown; liveAt?: unknown } | null;
  const live = (l: Row[] | undefined) => (Array.isArray(l) ? l : []).map((g) => g.live as Row | null);
  const net = (g: Row | null) => num(g?.net) ?? 0;
  const related = at("related-gaps:all") as { rows?: Row[]; looked?: unknown; stored?: unknown; asked?: unknown; setAside?: unknown; incomplete?: unknown; liveAt?: unknown } | null;
  const spells = await soft("gap record", q(`select source, kind, count(*)::int as spells, count(distinct key)::int as gaps, count(*) filter (where checks >= 2)::int as "seenTwice",
      percentile_cont(0.5) within group (order by extract(epoch from (last_seen - first_seen)) / 60)::float8 as "middleMinutes", percentile_cont(0.5) within group (order by best_profit)::float8 as "middleBestDollars", max(best_profit)::float8 as "mostDollars", percentile_cont(0.5) within group (order by outlay)::float8 as "middleOutlay"
    from arb_sightings where first_seen > now() - interval '7 days' group by source, kind order by source, kind`), [] as Row[]);
  const n = (v: string) => events.filter((e) => e.venue === v);
  return {
    ok: true, at: new Date(now).toISOString(), id: FUNNEL_ID, billsPct: bills == null ? null : bills * 100,
    possible: { kalshi: { questions: n("kalshi").length, outcomes: n("kalshi").reduce((s, e) => s + e.n, 0) }, polymarket: { questions: n("polymarket").length, outcomes: n("polymarket").reduce((s, e) => s + e.n, 0) } },
    joinedQuestions: joined.length, widerPairsFound: wide.length, leftOutAsPointSpread: margin, site: told("site"), wider: told("wider"),
    lastLiveCheck: gaps ? { at: gaps.liveAt ?? null, paired: gaps.paired ?? null, gapped: gaps.gapped ?? null, tooWide: gaps.tooWide ?? null, asked: live(gaps.cross).filter(Boolean).length, underAfterFees: live(gaps.cross).filter((g) => net(g) > 0).length, oneWinner: { looked: gaps.fieldsChecked ?? null, kept: gaps.fields?.length ?? 0, underAfterFees: live(gaps.fields).filter((g) => net(g) > 0).length }, ladders: { looked: gaps.laddersChecked ?? null, kept: gaps.ladders?.length ?? 0, underAfterFees: live(gaps.ladders).filter((g) => net(g) > 0).length } } : null,
    setsOnOneSite: related ? { at: related.liveAt ?? null, looked: related.looked ?? null, stored: related.stored ?? null, asked: related.asked ?? null, noOutcomeThatCoversTheRest: related.setAside ?? null, notWhole: related.incomplete ?? null, held: related.rows?.length ?? 0, heldDollars: (related.rows ?? []).reduce((s, r) => s + (num(r.profit) ?? 0), 0) } : null,
    gapRecord7days: spells, notRead,
    note: "Stored rows only. 'wider' is a joining of titles for this count alone: no page, list or record uses it, and its rules are not checked. Under $1 is not a gain: both sides of a pair that is not one bet can lose. Polymarket's list gives no size.",
  };
}
