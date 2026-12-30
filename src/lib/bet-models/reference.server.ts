// The collector's betsmodel step and what the pages read from it (owner 2026-12-08). Each run:
//   1. takes the outside reads the collector's own outside pass wrote in the last 26 hours (outside_marks: a source's
//      chance beside the exchange's live bid and ask) and turns them into one reference per bet and family (families.ts);
//   2. for Bitcoin and Ether questions the outside pass has already recognised, reads Deribit's option chain (one
//      request per coin per run, the same public endpoint the outside reader uses) and prices EVERY level of those
//      questions against the stored quotes (crypto.ts);
//   3. writes each bet's first reference of the day (bet_refs) and its first flag ever (bet_ref_flags), both never
//      edited, so the forward record grades itself from settled bets;
//   4. keeps the current picture (references, flags, the families' records, second crowds, cross-exchange gaps and
//      what moved) in kv, which is all a page view reads.
// It asks neither exchange anything. No advice, stake or order anywhere.
import type { Sql } from "@/lib/db";
import { fetchChain, levelChanceAt, pickExpiries, settleTime, MAX_AGE_MS, MIN_CHANCE_MS, type Chain } from "@/lib/outside/deribit-options";
import { leadingLevel, plausibleLevel } from "@/lib/outside/cboe";
import type { Coin } from "@/lib/outside/deribit";
import { cryptoReference } from "@/lib/bet-models/crypto";
import { combine, CROWDS, emptyReference, familyOfSource, isCrowd, sourceName } from "@/lib/bet-models/families";
import { insightFor, type Insight, type NewsLine } from "@/lib/bet-models/insight";
import { keepVerdict } from "@/lib/algo12/kept.server";
import { refStands, startBounds, startOf, startState, type StartState } from "@/lib/game-start";
import { hasColumn, newestLines } from "@/lib/game-start.server";
import { PAIR_FRESH_SQL } from "@/lib/bet-gap-sql";
import { notLockIn } from "@/lib/pair-check";
import { checkPairs, pairId } from "@/lib/pair-check.server";
import { crossAfterFees, flagFor, gapOf, MAX_QUOTE_AGE_MS, rank, type Flag, type Gap } from "@/lib/bet-models/mismatch";
import { applyFamilyRule, familyRecord, type FlagRow, type RefRow } from "@/lib/bet-models/record";
import { FAMILIES, NO_REFERENCE, SPECS, type Arm, type Family, type FamilyRecord, type Reference, type RefInput } from "@/lib/bet-models/types";

export const LIVE_KEY = "bet-models-live";
/** The step runs at most this often. */
export const EVERY_MIN = 10;
/** Most coin bets priced in one run (the most traded first), and most references kept in the page's picture. A written row is about half a kilobyte: each source's own method text stays in outside_marks and is not copied. */
export const CRYPTO_PER_RUN = 400;
export const LIVE_KEPT = 300;
const DAY_MS = 86400000;

const num = (x: unknown): number | null => (x == null || x === "" || !Number.isFinite(Number(x)) ? null : Number(x));
const iso = (x: unknown): string | null => {
  if (x == null || x === "") return null;
  const t = x instanceof Date ? x.getTime() : Date.parse(String(x));
  return Number.isFinite(t) ? new Date(t).toISOString() : null;
};

/** One reference as the pages see it: the bet, the reference, the quote beside it and what the two say together. */
export type LiveRef = {
  venue: string;
  id: string;
  eventId: string;
  event: string;
  outcome: string;
  url: string;
  closesAt: string | null;
  family: Family;
  p: number;
  low: number;
  high: number;
  arms: Arm[];
  inputs: RefInput[];
  asOf: string | null;
  /** algo26, games only: when the game starts (null: not known to the minute) and when the bookmaker's line was stored. */
  startsAt?: string | null;
  lineAt?: string | null;
  /** Its stated starts are of two different games, or a game put off: treated as not known. */
  startClash?: true;
  /** When the reference was worked out, and the quote it is set beside. */
  at: string;
  bid: number | null;
  ask: number | null;
  feeRate: number | null;
  quoteAt: string | null;
  /** True when the stored quote was too old for a flag to be written. */
  staleQuote: boolean;
  changeDay: number | null;
  changeHour: number | null;
  /** Shares resting at the stored best bid and ask (the exchange's own sizes; null when not stored). A flag says nothing about how many would fill. */
  bidSize: number | null;
  askSize: number | null;
  gap: Gap;
  flag: Flag | null;
  insight: Insight | null;
};
/** algo26: a bookmaker's line whose game is within the hour of its start or past it. Shown as what it is: from before the start, compared with nothing. */
export type PastLine = { venue: string; id: string; eventId: string; event: string; outcome: string; url: string; closesAt: string | null; startsAt: string | null; state: StartState; chance: number; lineAt: string | null; bid: number | null; ask: number | null; quoteAt: string | null };
export type Crowd = { venue: string; id: string; event: string; outcome: string; url: string; source: string; chance: number; bid: number | null; ask: number | null; at: string | null };
export type CrossGap = { title: string; afterFees: number; kalshiUrl: string; polymarketUrl: string; /** The older of the two quotes. */ seenAt: string | null; kalshiSeenAt?: string | null; polymarketSeenAt?: string | null; /** kpm5: why the two are not confirmed as one bet; null when the rule check accepts them, absent on a row written before the check. */ unsure?: string | null };
export type ModelBoard = {
  at: string | null;
  records: FamilyRecord[];
  /** Flagged mismatches, best expected return first; then the widest gaps that did not clear the rule. */
  flags: LiveRef[];
  watch: LiveRef[];
  counts: Array<{ family: Family; label: string; refs: number; flags: number }>;
  crowds: Crowd[];
  cross: CrossGap[];
  /** algo26: games whose line is from before the start, soonest started first; absent on a picture kept before it. */
  past?: PastLine[];
  note: string;
};
export type Live = ModelBoard & { refs: LiveRef[] };

type MarkRow = { venue: string; id: string; source: string; day: string; at: unknown; event_id: string; event: string; outcome: string; url: string; chance: unknown; bid: unknown; ask: unknown; closes_at: unknown; source_as_of: string; fee_rate: unknown; change_day: unknown; change_hour: unknown; live_bid?: unknown; live_ask?: unknown; live_at?: unknown; bid_size: unknown; ask_size: unknown; starts_at?: unknown; rule_start?: unknown };

export const MARKS_SQL = `select m.venue, m.id, m.source, m.day::text as day, m.at, m.event_id, m.event, m.outcome, m.url, m.chance, m.bid, m.ask, m.closes_at, m.source_as_of,
    b.fee_rate, b.change_day, b.change_hour, b.bid_size, b.ask_size, b.bid as live_bid, b.ask as live_ask, b.seen_at as live_at,
    to_jsonb(m)->>'starts_at' as starts_at, to_jsonb(r)->'terms'->>'starts' as rule_start
  from outside_marks m left join bets b on b.venue = m.venue and b.id = m.id left join bet_rules r on r.venue = m.venue and r.id = m.id
  where m.at > now() - interval '26 hours' and m.rev >= 2 and (m.closes_at is null or m.closes_at > now())
  order by m.at desc`;
/** Every open level of the coin questions the outside pass has recognised in the last fourteen days (its reader saw the full rules). */
export const CRYPTO_SQL = `select b.venue, b.id, b.event_id, b.event, b.outcome, b.bid, b.ask, b.fee_rate, b.closes_at, b.url, b.seen_at, b.change_day, b.change_hour, b.bid_size, b.ask_size, e.coin
  from bets b join (
    select distinct b0.venue, b0.event_id, upper(right(m.source, 3)) as coin
    from outside_marks m join bets b0 on b0.venue = m.venue and b0.id = m.id
    where m.source like 'deribit-options-%' and m.at > now() - interval '14 days') e on e.venue = b.venue and e.event_id = b.event_id
  where b.closes_at > now() + interval '12 hours' and b.closes_at < now() + interval '30 days'
  order by b.volume_day desc limit ${CRYPTO_PER_RUN}`;
export const CROSS_SQL = `with one as (select match_key from bets where match_key <> '' and closes_at > now() group by match_key
    having count(*) filter (where venue = 'kalshi') = 1 and count(*) filter (where venue = 'polymarket') = 1 and count(*) = 2)
  select k.id as kid, p.id as pid, k.event, k.outcome, k.url as kurl, k.bid as kbid, k.ask as kask, k.fee_rate as kfee, p.url as purl, p.bid as pbid, p.ask as pask, p.fee_rate as pfee, least(k.seen_at, p.seen_at) as seen, k.seen_at as kseen, p.seen_at as pseen
  from one join bets k on k.match_key = one.match_key and k.venue = 'kalshi' join bets p on p.match_key = one.match_key and p.venue = 'polymarket'
  where ${PAIR_FRESH_SQL}`;
export const REFS_RECORD_SQL = `select distinct on (r.venue, r.id, r.family) r.family, r.day::text as day, r.p, r.bid, r.ask, r.closes_at, x.yes, r.venue, r.id, r.at, to_jsonb(r)->>'starts_at' as starts_at
  from bet_refs r left join bet_results x on x.venue = r.venue and x.id = r.id order by r.venue, r.id, r.family, r.day`;
export const FLAGS_RECORD_SQL = `select f.family, f.at, f.side, f.cost, f.closes_at, x.yes, f.venue, f.price, f.low, f.high, x.checked_at, f.id, to_jsonb(f)->>'starts_at' as starts_at from bet_ref_flags f left join bet_results x on x.venue = f.venue and x.id = f.id`;

/** The families' forward records, from the two tables and the settled results. */
export async function modelRecords(sql: Sql, now = Date.now()): Promise<FamilyRecord[]> {
  // algo26 (register 2026-12-30-algo26-rows-after-the-start): where each game row stood against its start, from stored times only.
  const lines = await newestLines(sql);
  const stood = (r: Record<string, unknown>): StartState | undefined => (r.family === "sports" ? startState({ venue: String(r.venue), id: String(r.id), stated: [iso(r.starts_at)], line: lines.get(`${r.venue}|${r.id}`) ?? null }, Date.parse(iso(r.at) ?? "")) : undefined);
  const refs = ((await sql.query(REFS_RECORD_SQL)) as unknown as Array<Record<string, unknown>>).map((r): RefRow => ({ family: String(r.family) as Family, day: String(r.day), p: Number(r.p), bid: num(r.bid), ask: num(r.ask), closesAt: iso(r.closes_at), yes: r.yes == null ? null : r.yes === true, start: stood(r) }));
  const flags = ((await sql.query(FLAGS_RECORD_SQL)) as unknown as Array<Record<string, unknown>>).map((r): FlagRow => ({ family: String(r.family) as Family, at: iso(r.at) ?? "", side: r.side === "no" ? "no" : "yes", cost: Number(r.cost), closesAt: iso(r.closes_at), yes: r.yes == null ? null : r.yes === true, venue: String(r.venue), price: Number(r.price), low: Number(r.low), high: Number(r.high), gradedAt: iso(r.checked_at), start: stood(r) }));
  const out: FamilyRecord[] = [];
  // algo12: each entry is judged once; its first verdict (after the family step) stands.
  for (const rec of applyFamilyRule(FAMILIES.map((f) => familyRecord(f, refs, flags, now)))) out.push(await keepVerdict(sql, rec.testId, rec, (x) => x.state !== "collecting"));
  return out;
}

type Built = Omit<LiveRef, "insight" | "gap" | "flag"> & { day: string };

/** The references of the four families the outside pass feeds, one per bet and family, from its newest marks. */
export function fromMarks(rows: MarkRow[], nowIso: string): { built: Built[]; crowds: Crowd[] } {
  const byBet = new Map<string, MarkRow[]>();
  const crowds: Crowd[] = [];
  const seenCrowd = new Set<string>();
  for (const r of rows) {
    const chance = num(r.chance);
    if (chance == null) continue;
    if (isCrowd(r.source)) {
      const k = `${r.venue}|${r.id}|${r.source}`;
      if (!seenCrowd.has(k)) {
        seenCrowd.add(k);
        crowds.push({ venue: r.venue, id: r.id, event: r.event, outcome: r.outcome, url: r.url, source: CROWDS[r.source], chance, bid: num(r.bid), ask: num(r.ask), at: iso(r.at) });
      }
      continue;
    }
    if (!familyOfSource(r.source)) continue;
    const k = `${r.venue}|${r.id}`;
    byBet.set(k, [...(byBet.get(k) ?? []), r]);
  }
  const built: Built[] = [];
  for (const list of byBet.values()) {
    for (const family of FAMILIES) {
      if (family === "crypto") continue;
      // Rows come newest first: the first of each source is its newest read.
      const newest = new Map<string, MarkRow>();
      for (const r of list) if (familyOfSource(r.source) === family && !newest.has(r.source)) newest.set(r.source, r);
      if (!newest.size) continue;
      const arms: Arm[] = [...newest.values()].map((r) => ({ id: r.source, source: sourceName(r.source), chance: Number(r.chance), asOf: r.source_as_of || iso(r.at) || "" }));
      const ref = combine(family, arms);
      if (!ref || ref.p == null || ref.low == null || ref.high == null) continue;
      // THE QUOTE (graderfix 2026-12-09). A mark is written once a UTC day with the exchange's quote of that moment, and
      // is read here for 26 hours: taken as "live" it priced a flag or a pick at up to a day old. The quote is now the
      // newest one stored: the mark's own, or the list's (bets.bid/ask/seen_at) when that was read later. Either way it
      // carries its own time, and one older than MAX_QUOTE_AGE_MS is stale: no flag, no pick, no quote in bet_refs
      // (the rule the coin family already had).
      const q = [...newest.values()][0];
      const markAt = iso(q.at);
      const listAt = iso(q.live_at);
      const useList = listAt != null && (markAt == null || Date.parse(listAt) > Date.parse(markAt));
      const quoteAt = useList ? listAt : markAt;
      const staleQuote = !quoteAt || Date.parse(nowIso) - Date.parse(quoteAt) > MAX_QUOTE_AGE_MS;
      const facts = { venue: q.venue, id: q.id, stated: [...newest.values()].flatMap((r) => [iso(r.starts_at), iso(r.rule_start)]) };
      const game = family === "sports" ? { startsAt: startOf(facts), lineAt: markAt, ...(startBounds(facts).known === "clash" ? { startClash: true as const } : {}) } : {};
      built.push({ ...game, venue: q.venue, id: q.id, eventId: q.event_id, event: q.event, outcome: q.outcome, url: q.url, closesAt: iso(q.closes_at), family, p: ref.p, low: ref.low, high: ref.high, arms: ref.arms, inputs: ref.inputs, asOf: ref.asOf, at: nowIso, bid: num(useList ? q.live_bid : q.bid), ask: num(useList ? q.live_ask : q.ask), feeRate: num(q.fee_rate), quoteAt, staleQuote, changeDay: num(q.change_day), changeHour: num(q.change_hour), bidSize: num(q.bid_size), askSize: num(q.ask_size), day: q.day });
    }
  }
  return { built, crowds };
}

type CryptoRow = { venue: string; id: string; event_id: string; event: string; outcome: string; bid: unknown; ask: unknown; fee_rate: unknown; closes_at: unknown; url: string; seen_at: unknown; change_day: unknown; change_hour: unknown; bid_size?: unknown; ask_size?: unknown; coin: string };

/** Every level of the recognised coin questions against the chain. A bet whose level, date or strikes cannot be read is left out, never forced. */
export function fromChains(rows: CryptoRow[], chains: Partial<Record<Coin, Chain | null>>, now: number): Built[] {
  const out: Built[] = [];
  const nowIso = new Date(now).toISOString();
  for (const r of rows) {
    const coin = r.coin === "BTC" || r.coin === "ETH" ? (r.coin as Coin) : null;
    const chain = coin ? chains[coin] : null;
    const closesAt = iso(r.closes_at);
    if (!chain || !closesAt || Math.abs(now - chain.asOf) > MAX_AGE_MS) continue;
    const question = { venue: r.venue, title: r.event, category: "Crypto", closesAt, rules: "", outcomes: [{ label: r.outcome || "Yes", price: null }] };
    const lead = leadingLevel(question);
    const at = settleTime(question);
    if (!lead || at == null || at - now < MIN_CHANCE_MS || at - now > 30 * DAY_MS) continue;
    const spot = chain.expiries.find((e) => e.expiry > now)?.forward ?? chain.index;
    if (!spot || !plausibleLevel(lead.level, spot, 1 / 3, 3)) continue;
    const bracket = pickExpiries(chain, at, now);
    const got = bracket ? levelChanceAt(bracket, lead.level, at, now) : null;
    if (!got) continue;
    const ref = cryptoReference(lead.level, got.parts, got.chance, at, now, new Date(chain.asOf).toISOString());
    if (!ref) continue;
    const seen = iso(r.seen_at);
    const stale = !seen || now - Date.parse(seen) > MAX_QUOTE_AGE_MS;
    out.push({ venue: r.venue, id: r.id, eventId: r.event_id, event: r.event, outcome: r.outcome, url: r.url, closesAt, family: "crypto", p: ref.p, low: ref.low, high: ref.high, arms: ref.arms, inputs: ref.inputs, asOf: new Date(chain.asOf).toISOString(), at: nowIso, bid: num(r.bid), ask: num(r.ask), feeRate: num(r.fee_rate), quoteAt: seen, staleQuote: stale, changeDay: num(r.change_day), changeHour: num(r.change_hour), bidSize: num(r.bid_size), askSize: num(r.ask_size), day: nowIso.slice(0, 10) });
  }
  return out;
}

const REF_COLS = "venue text, id text, family text, day date, event_id text, event text, outcome text, url text, p float8, low float8, high float8, arms jsonb, inputs jsonb, source_as_of text, bid float8, ask float8, fee_rate float8, quote_at timestamptz, closes_at timestamptz, test_id text";
const FLAG_COLS = "venue text, id text, family text, event_id text, event text, outcome text, url text, side text, price float8, fee float8, cost float8, p float8, low float8, high float8, edge float8, edge_near float8, bid float8, ask float8, closes_at timestamptz, test_id text";

export type ModelDeps = { chain?: (coin: Coin, now: number) => Promise<Chain | null> };

type Game = Pick<LiveRef, "venue" | "id" | "startsAt" | "startClash">;
const gameState = (l: Game, now: number): StartState => (l.startClash ? "unknown" : startState({ venue: l.venue, id: l.id, stated: [l.startsAt] }, now));
const ahead = (l: Game, now: number): boolean => gameState(l, now) === "ahead";
/** The games whose line is from before the start, the latest started first. One with no known start is counted, not listed. */
const pastLines = (xs: ReadonlyArray<Built | LiveRef>, now: number): PastLine[] =>
  xs
    .map((b) => ({ b, state: gameState(b, now) }))
    .filter((x) => x.state === "started" || x.state === "inside")
    .map(({ b, state }): PastLine => ({ venue: b.venue, id: b.id, eventId: b.eventId, event: b.event, outcome: b.outcome, url: b.url, closesAt: b.closesAt, startsAt: b.startsAt ?? null, state, chance: b.p, lineAt: b.lineAt ?? null, bid: b.bid, ask: b.ask, quoteAt: b.quoteAt }))
    .sort((a, b) => (b.startsAt ?? "").localeCompare(a.startsAt ?? ""))
    .slice(0, 40);

/** One run of the step. Never throws for a source that did not answer; returns the note the bets step keeps. */
export async function runBetModels(sql: Sql, now = Date.now(), deps: ModelDeps = {}): Promise<string> {
  const { claim } = await import("@/lib/bets.server");
  if (!(await claim(sql, "bet-models-run", EVERY_MIN))) return "bet models: ran recently";
  const nowIso = new Date(now).toISOString();
  const marks = (await sql.query(MARKS_SQL)) as unknown as MarkRow[];
  const { built, crowds } = fromMarks(marks, nowIso);
  // Coin questions: one chain per coin that has a recognised question, none when there is none.
  const cryptoRows = (await sql.query(CRYPTO_SQL).catch(() => [])) as unknown as CryptoRow[];
  const chains: Partial<Record<Coin, Chain | null>> = {};
  for (const coin of ["BTC", "ETH"] as const) if (cryptoRows.some((r) => r.coin === coin)) chains[coin] = await (deps.chain ?? fetchChain)(coin, now).catch(() => null);
  const coins = fromChains(cryptoRows, chains, now);
  // algo26: a game's line is set beside a price only while the game is more than an hour from a known start.
  const games = built.filter((b) => b.family === "sports" && !ahead(b, now));
  const past = pastLines(games, now);
  const noStart = games.filter((b) => gameState(b, now) === "unknown").length;
  const all = [...built.filter((b) => b.family !== "sports" || ahead(b, now)), ...coins];
  // Today's first reference of each bet and family, and each bet's first flag: written once, never edited.
  const live: LiveRef[] = all.map((b) => {
    const q = { bid: b.bid, ask: b.ask, feeRate: b.feeRate };
    return { ...b, gap: gapOf(b.venue, b, q), flag: b.staleQuote ? null : flagFor(b.venue, b, q), insight: null };
  });
  const refRows = all.map((b) => ({ venue: b.venue, id: b.id, family: b.family, day: b.day, event_id: b.eventId, event: b.event, outcome: b.outcome, url: b.url, p: b.p, low: b.low, high: b.high, arms: b.arms, inputs: b.inputs, source_as_of: b.asOf ?? "", bid: b.staleQuote ? null : b.bid, ask: b.staleQuote ? null : b.ask, fee_rate: b.feeRate, quote_at: b.quoteAt, closes_at: b.closesAt, test_id: SPECS[b.family].testId, starts_at: b.startsAt ?? null }));
  // The three columns arrive by migration 0378; a row is written without them until then.
  const kept378 = await hasColumn(sql, "bet_ref_flags", "line_at").catch(() => false);
  const [refMore, flagMore] = kept378 ? [["starts_at"], ["starts_at", "line_at", "quote_at"]] : [[], []];
  const names = (more: readonly string[]) => more.map((c) => `, ${c}`).join("");
  const types = (more: readonly string[]) => more.map((c) => `, ${c} timestamptz`).join("");
  let wrote = 0;
  for (let i = 0; i < refRows.length; i += 400) {
    const got = (await sql.query(
      `insert into bet_refs (venue, id, family, day, event_id, event, outcome, url, p, low, high, arms, inputs, source_as_of, bid, ask, fee_rate, quote_at, closes_at, test_id${names(refMore)})
       select venue, id, family, day, event_id, event, outcome, url, p, low, high, arms, inputs, source_as_of, bid, ask, fee_rate, quote_at, closes_at, test_id${names(refMore)} from jsonb_to_recordset($1::jsonb) as x(${REF_COLS}${types(refMore)})
       on conflict do nothing returning 1`,
      [JSON.stringify(refRows.slice(i, i + 400))],
    )) as unknown[];
    wrote += got.length;
  }
  const flagRows = live.filter((l) => l.flag).map((l) => ({ venue: l.venue, id: l.id, family: l.family, event_id: l.eventId, event: l.event, outcome: l.outcome, url: l.url, side: l.flag!.side, price: l.flag!.price, fee: l.flag!.fee, cost: l.flag!.cost, p: l.p, low: l.low, high: l.high, edge: l.flag!.edge, edge_near: l.flag!.edgeNear, bid: l.bid, ask: l.ask, closes_at: l.closesAt, test_id: SPECS[l.family].testId, starts_at: l.startsAt ?? null, line_at: l.lineAt ?? null, quote_at: l.quoteAt }));
  let flagged = 0;
  if (flagRows.length) {
    const got = (await sql.query(
      `insert into bet_ref_flags (venue, id, family, event_id, event, outcome, url, side, price, fee, cost, p, low, high, edge, edge_near, bid, ask, closes_at, test_id${names(flagMore)})
       select venue, id, family, event_id, event, outcome, url, side, price, fee, cost, p, low, high, edge, edge_near, bid, ask, closes_at, test_id${names(flagMore)} from jsonb_to_recordset($1::jsonb) as x(${FLAG_COLS}${types(flagMore)})
       on conflict do nothing returning 1`,
      [JSON.stringify(flagRows)],
    )) as unknown[];
    flagged = got.length;
  }
  // The picture a page reads: flags first, then the widest gaps, with what moved.
  const records = await modelRecords(sql, now).catch(() => [] as FamilyRecord[]);
  const flags = rank(live.filter((l): l is LiveRef & { flag: Flag } => l.flag != null));
  const absGap = (l: LiveRef) => Math.max(l.gap.yesAfterFees ?? -1, l.gap.noAfterFees ?? -1);
  const watch = live.filter((l) => !l.flag && l.gap.raw != null).sort((a, b) => absGap(b) - absGap(a));
  const kept = [...flags, ...watch].slice(0, LIVE_KEPT);
  const shown = [...flags.slice(0, 40), ...watch.slice(0, 20)];
  const ids = shown.map((l) => l.id);
  const prev = new Map<string, { p: number; day: string }>();
  if (ids.length) {
    const rows = (await sql.query(`select distinct on (venue, id, family) venue, id, family, p, day::text as day from bet_refs where id = any($1::text[]) and day < $2::date order by venue, id, family, day desc`, [ids, nowIso.slice(0, 10)]).catch(() => [])) as unknown as Array<Record<string, unknown>>;
    for (const r of rows) prev.set(`${r.venue}|${r.id}|${r.family}`, { p: Number(r.p), day: String(r.day) });
  }
  const news = ((await sql.query(`select title, url, source, coalesce(published, fetched) as at, coins from news_items where fetched > now() - interval '24 hours' order by fetched desc limit 2000`).catch(() => [])) as unknown as Array<Record<string, unknown>>).map(
    (n): NewsLine & { coins: string[] } => ({ title: String(n.title ?? ""), url: String(n.url ?? ""), source: String(n.source ?? ""), at: iso(n.at), coins: Array.isArray(n.coins) ? n.coins.map(String) : [] }),
  );
  for (const l of shown) {
    const was = prev.get(`${l.venue}|${l.id}|${l.family}`);
    const mid = l.bid != null && l.ask != null ? (l.bid + l.ask) / 2 : null;
    l.insight = insightFor({ title: `${l.event} ${l.outcome}`, family: l.family, changeDay: l.changeDay, changeHour: l.changeHour, p: l.p, prevP: was?.p ?? null, prevDay: was?.day ?? null, price: mid, inputs: l.inputs, news });
  }
  const found: Array<CrossGap & { ids: { kalshi: string; polymarket: string } }> = [];
  for (const r of (await sql.query(CROSS_SQL).catch(() => [])) as unknown as Array<Record<string, unknown>>) {
    const g = crossAfterFees({ venue: "kalshi", bid: num(r.kbid), ask: num(r.kask), feeRate: num(r.kfee) }, { venue: "polymarket", bid: num(r.pbid), ask: num(r.pask), feeRate: num(r.pfee) });
    if (g != null && g > 0.001) found.push({ ids: { kalshi: String(r.kid), polymarket: String(r.pid) }, title: r.outcome && r.outcome !== r.event ? `${r.event}: ${r.outcome}` : String(r.event), afterFees: g, kalshiUrl: String(r.kurl ?? ""), polymarketUrl: String(r.purl ?? ""), seenAt: iso(r.seen), kalshiSeenAt: iso(r.kseen), polymarketSeenAt: iso(r.pseen) });
  }
  found.sort((a, b) => b.afterFees - a.afterFees);
  const checks = await checkPairs(sql, found.slice(0, 15).map((g) => g.ids)).catch(() => null);
  const cross: CrossGap[] = found.slice(0, 15).map(({ ids, ...g }) => ({ ...g, unsure: notLockIn({ kind: "cross", check: checks?.get(pairId(ids)) }) }));
  const counts = FAMILIES.map((f) => ({ family: f, label: SPECS[f].label, refs: live.filter((l) => l.family === f).length, flags: flags.filter((l) => l.family === f).length }));
  const chainNote = Object.entries(chains).filter(([, c]) => !c).map(([c]) => c);
  const note = `bet models: ${all.length} references (${counts.filter((c) => c.refs).map((c) => `${c.family} ${c.refs}`).join(", ") || "none"}), ${wrote} new today, ${flags.length} flagged (${flagged} new)${chainNote.length ? `, Deribit did not answer for ${chainNote.join(" and ")}` : ""}${games.length ? `; ${games.length} game ${games.length === 1 ? "line" : "lines"} not compared (${games.length - noStart} within the hour of the start or past it, ${noStart} with no known start)` : ""}`;
  const value: Live = { at: nowIso, records, flags: flags.slice(0, 40), watch: watch.slice(0, 20), counts, crowds: crowds.slice(0, 60), cross, past, note, refs: kept.map((l) => ({ ...l, insight: null })) };
  await sql.query(`insert into kv (key, value, at) values ($1, $2::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`, [LIVE_KEY, JSON.stringify(value)]);
  return note;
}

/**
 * algo26: the kept picture as it stands at `now`. It can be hours old, so a game that has come within the hour of its start
 * since, or started, leaves the references, flags and gaps and joins the lines from before the start.
 */
export function atNow(live: Live, now: number): Live {
  const on = (l: LiveRef) => l.family !== "sports" || ahead(l, now);
  const gone = live.refs.filter((l) => !on(l));
  const seen = new Set((live.past ?? []).map((p) => `${p.venue}|${p.id}`));
  const past = [...pastLines(gone.filter((l) => !seen.has(`${l.venue}|${l.id}`)), now), ...(live.past ?? []).map((p) => ({ ...p, state: startState({ venue: p.venue, id: p.id, stated: [p.startsAt] }, now) }))].sort((a, b) => (b.startsAt ?? "").localeCompare(a.startsAt ?? "")).slice(0, 40);
  if (!gone.length) return { ...live, past };
  const flags = live.flags.filter(on);
  return { ...live, refs: live.refs.filter(on), flags, watch: live.watch.filter(on), counts: live.counts.map((c) => (c.family === "sports" ? { ...c, refs: Math.max(0, c.refs - gone.length), flags: Math.max(0, c.flags - gone.filter((l) => l.flag).length) } : c)), past };
}

export async function liveKept(sql: Sql, now = Date.now()): Promise<Live | null> {
  const [row] = (await sql.query(`select value from kv where key = $1 and at > now() - interval '6 hours'`, [LIVE_KEY]).catch(() => [])) as Array<{ value: unknown }>;
  if (!row) return null;
  try {
    const v = typeof row.value === "string" ? JSON.parse(row.value) : row.value;
    return v && typeof v === "object" && Array.isArray((v as Live).refs) ? atNow(v as Live, now) : null;
  } catch {
    return null;
  }
}

const EMPTY: ModelBoard = { at: null, records: [], flags: [], watch: [], counts: [], crowds: [], cross: [], note: "" };

/** What the folded research section shows. Reads one kv row; asks nobody anything. */
export async function modelBoard(sql: Sql, venue?: string, now = Date.now()): Promise<ModelBoard> {
  const live = await liveKept(sql, now);
  if (!live) return EMPTY;
  const only = venue === "kalshi" || venue === "polymarket" ? venue : null;
  const keep = <T extends { venue: string }>(xs: T[]) => (only ? xs.filter((x) => x.venue === only) : xs);
  return { at: live.at, records: live.records, flags: keep(live.flags), watch: keep(live.watch), counts: live.counts, crowds: keep(live.crowds), cross: live.cross, past: keep(live.past ?? []), note: live.note };
}

const statusOf = (r: FamilyRecord | null): Reference["status"] => (r?.state === "passed" ? "passed" : r?.state === "no edge" ? "no edge" : "untested");

function asReference(x: { family: Family; p: number; low: number; high: number; arms: Arm[]; inputs: RefInput[]; asOf: string | null }, records: FamilyRecord[]): Reference {
  const spec = SPECS[x.family];
  const record = records.find((r) => r.family === x.family) ?? null;
  return { family: x.family, independent: true, p: x.p, low: x.low, high: x.high, method: spec.method, inputs: x.inputs, arms: x.arms, asOf: x.asOf, testId: spec.testId, skillTestId: spec.skillTestId, status: statusOf(record), record, note: statusOf(record) === "passed" ? "" : "Untested: this reference has not yet shown it beats the price after fees." };
}

export type QuestionKey = { venue: string; id: string; category?: string; title?: string };

/**
 * The reference for each bet asked about, keyed "venue|id": the current one from the step's picture, else the newest
 * written in the last two days, else the plain "no independent reference" answer for its kind of question. Every
 * reference carries its method, as-of time, registered test id and the family's forward record. Database only.
 */
export async function referencesFor(sql: Sql, questions: QuestionKey[]): Promise<Map<string, Reference>> {
  const out = new Map<string, Reference>();
  if (!questions.length) return out;
  const live = await liveKept(sql);
  const records = live?.records?.length ? live.records : await modelRecords(sql).catch(() => [] as FamilyRecord[]);
  const byKey = new Map((live?.refs ?? []).map((l) => [`${l.venue}|${l.id}`, l]));
  const missing: QuestionKey[] = [];
  for (const q of questions) {
    const l = byKey.get(`${q.venue}|${q.id}`);
    if (l) out.set(`${q.venue}|${q.id}`, asReference(l, records));
    else missing.push(q);
  }
  if (missing.length) {
    const rows = (await sql.query(
      `select distinct on (r.venue, r.id) r.venue, r.id, r.family, r.p, r.low, r.high, r.arms, r.inputs, r.source_as_of, to_jsonb(r)->>'starts_at' as starts_at from bet_refs r join unnest($1::text[], $2::text[]) as k(venue, id) on k.venue = r.venue and k.id = r.id
       where r.at > now() - interval '2 days' order by r.venue, r.id, r.at desc`,
      [missing.map((q) => q.venue), missing.map((q) => q.id)],
    ).catch(() => [])) as unknown as Array<Record<string, unknown>>;
    const parse = <T>(v: unknown): T[] => (Array.isArray(v) ? (v as T[]) : typeof v === "string" ? (JSON.parse(v) as T[]) : []);
    for (const r of rows) if (refStands({ family: String(r.family), venue: String(r.venue), id: String(r.id), startsAt: iso(r.starts_at) }, Date.now())) out.set(`${r.venue}|${r.id}`, asReference({ family: String(r.family) as Family, p: Number(r.p), low: Number(r.low), high: Number(r.high), arms: parse<Arm>(r.arms), inputs: parse<RefInput>(r.inputs), asOf: String(r.source_as_of || "") || null }, records));
    for (const q of missing) if (!out.has(`${q.venue}|${q.id}`)) out.set(`${q.venue}|${q.id}`, emptyReference(q.category ?? "", q.title ?? ""));
  }
  return out;
}

/** The single function the event cards and the picks page call: one bet's reference (see referencesFor). */
export async function referenceFor(sql: Sql, question: QuestionKey): Promise<Reference> {
  return (await referencesFor(sql, [question])).get(`${question.venue}|${question.id}`) ?? { ...emptyReference(question.category ?? "", question.title ?? ""), note: NO_REFERENCE };
}
