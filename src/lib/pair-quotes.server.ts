// kpm1 (register 2026-12-30-kpm1-matched-pair-quotes): the job behind pair-quotes.ts. GET /api/jobs?mode=pair-quotes
// (&dry=1 asks and reports but keeps no quote; &status=1 only reads), a step of bets-grade.yml between the most-traded
// re-reads and grading, so the site's jobs never ask Kalshi at once and the verdict record (:05, :35) and the boards kept
// after it see the new quotes. Off until /api/jobs?mode=pair-quotes-on. Kalshi is asked only through getJson (the shared
// pacer, its pause after a refusal, its counts); this job gives way first, stops on any refusal, and never makes more
// than its own 100 requests in 24 hours: each is written down BEFORE it is sent, so a run cut off still counts.
import type { Sql } from "@/lib/db";
import { getJson, isRefusal, pausedFor, timeLeft } from "@/lib/bets-guard";
import { isKeptCounts, sumCounts, type KeptCounts } from "@/lib/exchange-pacer";
import { claimRun, finishRun, holderName } from "@/lib/run-lock";
import { asPairQuotes, giveWay, mergeQuotes, pairAges, PAIR_LEASE_KEY, PAIR_LIMITS, PAIR_QUOTES_KEY, PAIR_STATE_KEY, PAIR_SWITCH_KEY, planBatches, readPairAnswer, sentInDay, type PairAges, type PairLeg, type PairQuotes } from "@/lib/pair-quotes";
import { tickWindowOpen } from "@/lib/tick-window";

const KALSHI = "https://api.elections.kalshi.com/trade-api/v2";

/**
 * The matched questions, as the board matches them (one listing of the same key on each exchange, both seen in the last
 * 12 hours), still open, each side with its newest read: the stored list's or the most-traded re-read's.
 */
export const PAIR_LEGS_SQL = `with one as (
    select match_key, max(id) filter (where venue = 'kalshi') as k, max(id) filter (where venue = 'polymarket') as p
      from bets where match_key <> '' and seen_at > now() - interval '12 hours'
     group by match_key having count(*) filter (where venue = 'kalshi') = 1 and count(*) filter (where venue = 'polymarket') = 1),
  hot as (select venue, id, max(at) as at from bet_snaps where src = 'hot' and at > now() - interval '40 minutes' and price is not null group by venue, id)
  select k.id as ticker, greatest(k.seen_at, hk.at) as k_at, greatest(p.seen_at, hp.at) as p_at
    from one
    join bets k on k.venue = 'kalshi' and k.id = one.k
    join bets p on p.venue = 'polymarket' and p.id = one.p
    left join hot hk on hk.venue = 'kalshi' and hk.id = k.id
    left join hot hp on hp.venue = 'polymarket' and hp.id = p.id
   where (k.closes_at is null or k.closes_at > now()) and (p.closes_at is null or p.closes_at > now())
   order by k.id`;

type State = { sent: number[]; last: unknown };
const parsed = (v: unknown): unknown => {
  try {
    return typeof v === "string" ? JSON.parse(v) : v;
  } catch {
    return null;
  }
};
const iso = (x: unknown): string | null => {
  if (x == null) return null;
  const t = x instanceof Date ? x.getTime() : Date.parse(String(x));
  return Number.isFinite(t) ? new Date(t).toISOString() : null;
};
const keep = (sql: Sql, key: string, value: unknown) =>
  sql.query(`insert into kv (key, value, at) values ($1, $2::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`, [key, JSON.stringify(value)]);

export type PairSwitch = { on: boolean; since: string | null };

async function readKept(sql: Sql): Promise<{ sw: PairSwitch; state: State; quotes: PairQuotes }> {
  const rows = (await sql.query(`select key, value from kv where key = any($1::text[])`, [[PAIR_SWITCH_KEY, PAIR_STATE_KEY, PAIR_QUOTES_KEY]])) as Array<{ key: string; value: unknown }>;
  const of = (key: string) => parsed(rows.find((r) => r.key === key)?.value);
  const sw = of(PAIR_SWITCH_KEY) as { on?: unknown; since?: unknown } | null | undefined;
  const st = of(PAIR_STATE_KEY) as { sent?: unknown; last?: unknown } | null | undefined;
  return {
    sw: { on: sw?.on === true, since: typeof sw?.since === "string" ? sw.since : null },
    state: { sent: Array.isArray(st?.sent) ? st.sent.filter((t): t is number => typeof t === "number") : [], last: st?.last ?? null },
    quotes: asPairQuotes(of(PAIR_QUOTES_KEY)),
  };
}

/** Turns the job on or off. On keeps the time it was turned on (the register splits rows by it); off takes the kept quotes away at once, so the board shows the stored ones. */
export async function setPairSwitch(sql: Sql, on: boolean, now = Date.now()): Promise<PairSwitch & { ok: true; note: string }> {
  const { sw } = await readKept(sql);
  const next: PairSwitch = { on, since: on ? (sw.on && sw.since ? sw.since : new Date(now).toISOString()) : null };
  await keep(sql, PAIR_SWITCH_KEY, next);
  if (!on) await sql.query(`delete from kv where key = $1`, [PAIR_QUOTES_KEY]);
  return { ok: true, ...next, note: on ? "matched Kalshi questions are read each half hour" : "off: the board shows the stored quotes" };
}

/** The quotes the board lays over its rows; none when the job is off or has not run. Never throws. */
export async function readPairQuotes(sql: Sql): Promise<PairQuotes> {
  const rows = (await sql.query(`select value from kv where key = $1`, [PAIR_QUOTES_KEY]).catch(() => [])) as Array<{ value: unknown }>;
  return asPairQuotes(rows[0]?.value);
}

export type PairRun = {
  ok: boolean; ran: boolean; dry: boolean; note: string; on: boolean; since: string | null;
  /** Tickers asked for, tickers Kalshi answered about, priced quotes among them, markets it said are not trading. */
  asked: number; answered: number; priced: number; shut: number;
  requests: number; requestsDay: number; refused: boolean;
  /** Ages at the same moment, without and with this run's quotes. */
  before: PairAges | null; after: PairAges | null; ms: number;
};

export async function runPairQuotes(sql: Sql, opts: { dry?: boolean; status?: boolean; now?: number } = {}): Promise<PairRun> {
  const t0 = Date.now();
  const clock = opts.now ?? t0;
  const run: PairRun = { ok: true, ran: false, dry: opts.dry === true, note: "", on: false, since: null, asked: 0, answered: 0, priced: 0, shut: 0, requests: 0, requestsDay: 0, refused: false, before: null, after: null, ms: 0 };
  const done = (note: string, more: Partial<PairRun> = {}): PairRun => ({ ...run, ...more, note, ms: Date.now() - t0 });
  if (!tickWindowOpen(new Date(clock))) return done("outside the database window: nothing done");
  const first = await readKept(sql);
  Object.assign(run, first.sw, { requestsDay: sentInDay(first.state.sent, t0).length });
  const readLegs = async (): Promise<PairLeg[]> => ((await sql.query(PAIR_LEGS_SQL)) as Array<Record<string, unknown>>).map((r) => ({ ticker: String(r.ticker), kalshiAt: iso(r.k_at), polymarketAt: iso(r.p_at) }));
  if (opts.status) {
    const ages = pairAges(await readLegs(), first.quotes, Date.now());
    return done("read only", { after: ages });
  }
  if (!first.sw.on && !opts.dry) return done("switched off: nothing asked");
  const holder = holderName("pair-quotes", t0);
  if (!(await claimRun(sql, { key: PAIR_LEASE_KEY, holder, staleMinutes: 2 }))) return done("another run is going: nothing asked");
  try {
    // Read again under the lease: the day's count must include the run that has just finished.
    const kept = await readKept(sql);
    const { loadRefusals, saveRefusals } = await import("@/lib/bets.server");
    await loadRefusals(sql);
    const counts = ((await sql.query(`select value from kv where key like 'exchange-requests:%' and at > now() - interval '2 hours'`)) as Array<{ value: unknown }>).map((r) => parsed(r.value)).filter((v): v is KeptCounts => isKeptCounts(v));
    const why = giveWay(sumCounts(counts, Date.now()).kalshi, pausedFor(`${KALSHI}/markets`), kept.state.sent, Date.now());
    if (why) return done(`gave way: ${why}`);
    const legs = await readLegs();
    const batches = planBatches(legs.map((l) => newest(l, kept.quotes)), kept.state.sent, Date.now());
    let sent = sentInDay(kept.state.sent, Date.now());
    const before = pairAges(legs, kept.quotes, Date.now());
    if (!batches.length) return done(legs.length ? "every matched question was read in the last few minutes: nothing asked" : "no matched questions stored: nothing asked", { before, after: before });
    // kpm156: the places left in the last request, for listings with an outside chance; none while its switch is off.
    const extra = opts.dry ? [] : await import("@/lib/kpm156/reading.server").then((m) => m.fillFor(sql, new Set(legs.map((l) => l.ticker)), PAIR_LIMITS.perRequest - batches[batches.length - 1].length, Date.now())).catch(() => [] as string[]);
    let added = 0;
    let fresh: PairQuotes = {};
    const shut: string[] = [];
    let [asked, answered, requests, failed, refused] = [0, 0, 0, 0, false];
    const deadline = Date.now() + 15_000;
    for (const batch of batches) {
      if (timeLeft(deadline) < 2000) break;
      sent = [...sent, Date.now()];
      await keep(sql, PAIR_STATE_KEY, { sent, last: kept.state.last });
      asked += batch.length;
      const more = batch === batches[batches.length - 1] ? extra : [];
      const got = await getJson(`${KALSHI}/markets?limit=${PAIR_LIMITS.perRequest}&tickers=${[...batch, ...more].map(encodeURIComponent).join(",")}`, { timeoutMs: Math.min(6000, timeLeft(deadline)), share: "live", caller: "matched pairs" });
      if (got.skipped) {
        // Not sent (the queue was long, or a pause began): it does not count against the day.
        sent = sent.slice(0, -1);
        asked -= batch.length;
        refused = isRefusal(got.status);
        break;
      }
      requests += 1;
      if (isRefusal(got.status)) {
        refused = true;
        break;
      }
      if (got.status !== 200) {
        failed += 1;
        continue;
      }
      const a = readPairAnswer(batch, got.body, Date.now());
      fresh = { ...fresh, ...a.quotes };
      shut.push(...a.shut);
      answered += a.answered;
      if (more.length) {
        const b = readPairAnswer(more, got.body, Date.now());
        added = await import("@/lib/reading-plan.server").then((m) => m.keepPlanQuotes(sql, b.quotes, b.shut)).catch(() => 0);
      }
    }
    await saveRefusals(sql);
    const priced = Object.keys(fresh).length;
    const storedAt = new Map(legs.map((l) => [l.ticker, l.kalshiAt ? Date.parse(l.kalshiAt) : NaN]));
    // Only a quote newer than the stored one is kept.
    const newer = Object.fromEntries(Object.entries(fresh).filter(([t, q]) => !(Number(storedAt.get(t)) >= Date.parse(q.at))));
    const merged = mergeQuotes(kept.quotes, newer, shut, Date.now());
    const after = pairAges(legs, merged, Date.now());
    if (!opts.dry && (priced || shut.length)) await keep(sql, PAIR_QUOTES_KEY, merged);
    const note = `${opts.dry ? "dry run, nothing kept: " : ""}${priced} of ${asked} matched Kalshi markets priced in ${requests} request${requests === 1 ? "" : "s"}${extra.length ? `; ${added} of ${extra.length} others with an outside chance priced in the places left` : ""}${shut.length ? `; ${shut.length} not trading` : ""}${failed ? `; ${failed} request${failed === 1 ? "" : "s"} not answered` : ""}${refused ? "; stopped by a refusal" : ""}; comparable ${before.comparable} before, ${after.comparable} after, of ${after.pairs}; ${sent.length} of ${PAIR_LIMITS.perDay} requests used in 24 hours`;
    await keep(sql, PAIR_STATE_KEY, { sent, last: { at: new Date().toISOString(), dry: opts.dry === true, note } });
    return done(note, { ok: !refused, ran: true, asked, answered, priced, shut: shut.length, requests, requestsDay: sent.length, refused, before, after });
  } finally {
    await finishRun(sql, holder, PAIR_LEASE_KEY);
  }
}

/** A leg with this job's own kept read counted, so a market it has just read is not asked again. */
function newest(l: PairLeg, kept: PairQuotes): PairLeg {
  const at = kept[l.ticker]?.at;
  return at && !(l.kalshiAt && Date.parse(l.kalshiAt) >= Date.parse(at)) ? { ...l, kalshiAt: at } : l;
}
