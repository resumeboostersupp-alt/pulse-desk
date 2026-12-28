// bets13: the server side of the Kalshi 91-99c maker test's recorder (pure rules in maker.ts; register
// 2026-12-08-kalshi-dear-maker-tapes-forward with 2026-12-22-bets13-kalshi-dear-maker-recorder-rules).
//
// Run as /api/jobs?mode=bets13-maker inside the database's write window, called by bets-grade.yml after its hot-quotes
// call and before grading, so no two of the site's jobs ask Kalshi at once. It asks only api.elections.kalshi.com
// (public list, series and trade reads), through the site's paced, refusal-aware exchange reader (bets-guard.ts); a
// refusal stops the call and the refusal is shared with the site's other exchange readers; no other host is tried.
// It writes paper orders (stored rows only; no order is ever placed on any venue), the markets' tapes, the series fee
// schedules by day, and kv bets13-maker-status. dry=1 reads the store only: no exchange is asked and nothing is written.
import type { Sql } from "../db.ts";
import { getJson as guardedGet, isRefusal, type Got } from "../bets-guard.ts";
import { parseKalshiTrades } from "../bets-strategy.ts";
import { capOrders, H9_SERIES, MAKER_RULE, makerLine, makerStatus, nyParts, orderOf, parseMarketsPage, qualifies, sampleDay, scheduleFor, type FeeSchedule, type GradedOrder, type MakerStatus, type PaperOrder } from "./maker.ts";

const KALSHI = "https://api.elections.kalshi.com/trade-api/v2";
export const SAMPLE_KEY = "bets13-maker-sample";
export const STATUS_KEY = "bets13-maker-status";
export const VERDICT_KEY = "bets13-maker-verdict";

export type MakerDeps = {
  get: (url: string, timeoutMs: number) => Promise<Got>;
  now: () => number;
  /** The exchanges' shared refusal record (bets.server.ts loadRefusals / saveRefusals). */
  loadRefusals: (sql: Sql) => Promise<void>;
  saveRefusals: (sql: Sql) => Promise<void>;
};
const defaultDeps = (): MakerDeps => ({
  get: (url, timeoutMs) => guardedGet(url, { timeoutMs, share: "grading" }),
  now: () => Date.now(),
  loadRefusals: async (sql) => (await import("../bets.server.ts")).loadRefusals(sql),
  saveRefusals: async (sql) => (await import("../bets.server.ts")).saveRefusals(sql),
});

/**
 * algo14: `held` is the day's qualifying orders kept back until its reading ends, so the day's cap sees the whole day (the
 * 300 lowest hashes, as the recorder rules say). Until 2026-12-28's release the cap was filled series by series in
 * alphabetical order; a day begun that way (no `held`) ends that way, and its orders are never touched. The kept 300 of
 * what has been read so far always hold the 300 of the whole day, so no more than 300 wait.
 */
export type Sample = { day: string; done: string[]; missed: string[]; capped: number; orders: number; complete: boolean; held?: PaperOrder[] };
/** The first New York day capped over the whole day; the days before it stay as written. */
export const CAP_SINCE_KEY = "bets13-maker-cap-since";
export type CapRule = { wholeDaySince: string | null; daysBefore: number; ordersBefore: number };

export type SampleCounts = Omit<Sample, "held"> & { waiting: number };
const countsOf = ({ held, ...s }: Sample): SampleCounts => ({ ...s, waiting: s.complete ? 0 : (held?.length ?? 0) });

const asJson = <T,>(v: unknown): T | null => {
  if (v == null) return null;
  if (typeof v !== "string") return v as T;
  try {
    return JSON.parse(v) as T;
  } catch {
    return null;
  }
};
async function kvGet<T>(sql: Sql, key: string): Promise<T | null> {
  const [row] = (await sql.query(`select value from kv where key = $1`, [key])) as Array<{ value: unknown }>;
  return row ? asJson<T>(row.value) : null;
}
async function kvSet(sql: Sql, key: string, value: unknown): Promise<void> {
  await sql.query(`insert into kv (key, value, at) values ($1, $2::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`, [key, JSON.stringify(value)]);
}

/** The H9 series with at least one open stored Kalshi row closing 24 hours or more from now (the registered set to read). */
export async function seriesToRead(sql: Sql, now: number): Promise<string[]> {
  const rows = (await sql.query(
    `select distinct upper(split_part(coalesce(nullif(event_id, ''), id), '-', 1)) as s from bets where venue = 'kalshi' and closes_at > to_timestamp($1 / 1000.0) + interval '24 hours'`,
    [now],
  )) as Array<{ s: string }>;
  return rows.map((r) => String(r.s)).filter((s) => H9_SERIES.has(s)).sort();
}

/** Every order with its market's close and tape state, its first through and at fills from the stored tape, its result and fee schedules. */
export async function gradedOrders(sql: Sql): Promise<GradedOrder[]> {
  const rows = (await sql.query(
    `select o.ticker, o.event, o.series, o.category, o.ny_day::text as ny_day, o.price, extract(epoch from o.placed_at) * 1000 as placed,
            case when m.tape_state in ('reading', 'done', 'incomplete') then extract(epoch from m.close_at) * 1000 end as close,
            m.tape_state,
            (select extract(epoch from min(t.at)) * 1000 from maker_tape t where t.ticker = o.ticker and t.at > o.placed_at and t.at <= m.close_at and t.yes_price < o.price - 1e-9) as through_at,
            (select extract(epoch from min(t.at)) * 1000 from maker_tape t where t.ticker = o.ticker and t.at > o.placed_at and t.at <= m.close_at and t.yes_price <= o.price + 1e-9) as at_at,
            r.yes, r.id is not null as has_result
     from maker_orders o join maker_markets m on m.ticker = o.ticker
     left join bet_results r on r.venue = 'kalshi' and r.id = o.ticker
     order by o.placed_at`,
  )) as Array<{ ticker: string; event: string; series: string; category: string; ny_day: string; price: number; placed: number; close: number | null; tape_state: string; through_at: number | null; at_at: number | null; yes: boolean | null; has_result: boolean }>;
  const feeRows = (await sql.query(`select series, ny_day::text as day, fee_type, multiplier from maker_series_fees`)) as Array<{ series: string; day: string; fee_type: string; multiplier: number | null }>;
  const fees = new Map<string, FeeSchedule[]>();
  for (const f of feeRows) {
    const l = fees.get(f.series) ?? [];
    l.push({ day: f.day, feeType: f.fee_type, multiplier: f.multiplier == null ? null : Number(f.multiplier) });
    fees.set(f.series, l);
  }
  return rows.map((r) => {
    const throughAt = r.through_at == null ? null : Number(r.through_at);
    const fillDay = throughAt != null ? nyParts(throughAt).day : r.ny_day;
    const tape = (["waiting", "reading", "done", "incomplete"].includes(r.tape_state) ? r.tape_state : "waiting") as GradedOrder["tape"];
    return {
      ticker: r.ticker,
      event: r.event,
      series: r.series,
      category: r.category as GradedOrder["category"],
      nyDay: r.ny_day,
      price: Number(r.price),
      placedAt: Number(r.placed),
      closeAt: r.close == null ? null : Number(r.close),
      tape,
      throughAt,
      atAt: r.at_at == null ? null : Number(r.at_at),
      yes: r.has_result ? (r.yes == null ? null : r.yes === true) : undefined,
      schedule: scheduleFor(fees.get(r.series) ?? [], fillDay),
    };
  });
}

/** From which day the cap is the registered one, and what was written before it (counts only). */
export async function capRule(sql: Sql): Promise<CapRule> {
  const since = (await kvGet<{ day: string }>(sql, CAP_SINCE_KEY))?.day ?? null;
  const [b] = (await sql.query(`select count(distinct ny_day)::int as days, count(*)::int as n from maker_orders where $1::date is null or ny_day < $1::date`, [since])) as Array<{ days: number; n: number }>;
  return { wholeDaySince: since, daysBefore: Number(b?.days ?? 0), ordersBefore: Number(b?.n ?? 0) };
}

/** The day after one more series is read, and the orders to write now: none until the last series of a held day. Pure. */
export function afterSeries(sample: Sample, series: string, orders: readonly PaperOrder[]): { sample: Sample; write: PaperOrder[] } {
  const next: Sample = { ...sample, done: [...sample.done, series], missed: sample.missed.filter((x) => x !== series) };
  next.complete = next.missed.length === 0;
  if (!sample.held) {
    // A day begun before the change ends as it began: the cap is filled in the order the series are read.
    const { kept, capped } = capOrders(orders, Math.max(0, MAKER_RULE.capPerDay - sample.orders));
    return { sample: { ...next, orders: sample.orders + kept.length, capped: sample.capped + capped }, write: kept };
  }
  // The day's cap over everything read so far today: the lowest hashes, whatever series they come from.
  const { kept, capped } = capOrders([...sample.held, ...orders]);
  return { sample: { ...next, held: next.complete ? [] : kept, orders: kept.length, capped: sample.capped + capped }, write: next.complete ? kept : [] };
}

/** The held orders of a day whose reading has ended, written with the time and price of their own read. */
async function writeHeld(sql: Sql, sample: Sample): Promise<number> {
  return sample.held?.length ? writeOrders(sql, sample.held) : 0;
}

/** What the store says now, with no exchange asked: the dry run's answer and the status the live run keeps. */
export async function makerReadout(sql: Sql, now: number): Promise<{ status: MakerStatus; cap: CapRule; sample: SampleCounts | null; nextSample: string; storedCandidates: { series: number; markets: number; byCategory: Record<string, number> } }> {
  const status = makerStatus(await gradedOrders(sql), now);
  const sample = await kvGet<Sample>(sql, SAMPLE_KEY);
  const due = sampleDay(now, sample?.complete ? sample.day : null);
  const p = nyParts(now);
  const nextSample = due ? `due now (New York day ${due})` : p.hour < MAKER_RULE.sampleHourNY ? `today at 14:00 New York (${p.day})` : "tomorrow at 14:00 New York";
  // An estimate from the stored list (its quotes can be hours old): H9-series rows bid 91-99c, closing 24 hours or more away.
  const rows = (await sql.query(
    `select upper(split_part(coalesce(nullif(event_id, ''), id), '-', 1)) as s, count(*)::int as n from bets
     where venue = 'kalshi' and bid >= 0.91 - 1e-9 and bid <= 0.99 + 1e-9 and closes_at > to_timestamp($1 / 1000.0) + interval '24 hours' group by 1`,
    [now],
  )) as Array<{ s: string; n: number }>;
  const byCategory: Record<string, number> = { crypto: 0, economic: 0, weather: 0 };
  let series = 0;
  let markets = 0;
  for (const r of rows) {
    const c = H9_SERIES.get(String(r.s));
    if (!c) continue;
    series += 1;
    markets += Number(r.n);
    byCategory[c] += Number(r.n);
  }
  return { status, cap: await capRule(sql), sample: sample && countsOf(sample), nextSample, storedCandidates: { series, markets, byCategory } };
}

export type MakerRun = { ok: boolean; ran: boolean; dry: boolean; note: string; ms: number; requests?: number; wrote?: number; status?: MakerStatus; cap?: CapRule; sample?: SampleCounts | null; nextSample?: string; storedCandidates?: { series: number; markets: number; byCategory: Record<string, number> } };

/** One call of the recorder. Never throws. */
export async function runMakerJob(sql: Sql, opts: { dry?: boolean; budgetMs?: number; maxRequests?: number } = {}, deps: MakerDeps = defaultDeps()): Promise<MakerRun> {
  const t0 = deps.now();
  const until = t0 + Math.max(2000, opts.budgetMs ?? 20_000);
  const maxRequests = Math.max(1, opts.maxRequests ?? 40);
  try {
    if (opts.dry) {
      const r = await makerReadout(sql, t0);
      return { ok: true, ran: false, dry: true, note: `dry run, nothing asked or written: ${makerLine(r.status)} Next sample: ${r.nextSample}. The stored list holds ${r.storedCandidates.markets} H9-series markets bid 91-99¢ closing 24 hours or more away, in ${r.storedCandidates.series} series.`, ms: deps.now() - t0, ...r };
    }
    await deps.loadRefusals(sql);
    let requests = 0;
    let refused = false;
    const notes: string[] = [];
    const ask = async (url: string): Promise<unknown | null> => {
      if (refused || requests >= maxRequests || until - deps.now() < 2500) return null;
      requests += 1;
      const got = await deps.get(url, Math.min(8000, until - deps.now() - 1000));
      if (isRefusal(got.status)) {
        refused = true;
        notes.push(`Kalshi refused (${got.status}${got.skipped ? ", held from an earlier refusal" : ""}); stopped`);
        return null;
      }
      return got.status === 200 ? got.body : null;
    };
    const left = () => !refused && requests < maxRequests && until - deps.now() >= 2500;
    let wrote = 0;

    // 1. The day's sample: once per New York day, from the first run at or after 14:00 New York.
    let sample = await kvGet<Sample>(sql, SAMPLE_KEY);
    const now = deps.now();
    if (sample && !sample.complete && sample.day !== nyParts(now).day) {
      // The day ended before every series was read: the rest are missed that day, never back-filled. What was read is
      // written now, before any tape of it is read (a tape is read only after its market's close, a day or more on).
      wrote += await writeHeld(sql, sample);
      sample = { ...sample, complete: true, held: sample.held && [] };
      await kvSet(sql, SAMPLE_KEY, sample);
      await sql.query(`insert into kv (key, value, at) values ('bets13-maker-missed', $1::jsonb, now()) on conflict (key) do update set value = coalesce(kv.value, '[]'::jsonb) || excluded.value, at = excluded.at`, [JSON.stringify([{ day: sample.day, missedSeries: sample.missed.length }])]);
    }
    const day = sampleDay(now, sample?.complete ? sample.day : null);
    if (day) {
      if (!sample || sample.day !== day) {
        // A day before this one that never began its sample is missed (counted by the gap in the order days).
        const all = await seriesToRead(sql, now);
        sample = { day, done: [], missed: all, capped: 0, orders: 0, complete: all.length === 0, held: [] };
        await sql.query(`insert into kv (key, value, at) values ($1, $2::jsonb, now()) on conflict (key) do nothing`, [CAP_SINCE_KEY, JSON.stringify({ day })]);
        await kvSet(sql, SAMPLE_KEY, sample);
      }
      const todo = [...sample.missed];
      for (const series of todo) {
        if (!left()) break;
        const listed: Array<{ m: ReturnType<typeof parseMarketsPage>["markets"][number]; readAt: number }> = [];
        let cursor = "";
        let pages = 0;
        let finished = false;
        let readAt = deps.now();
        while (left() && pages < MAKER_RULE.maxPagesPerSeries) {
          readAt = deps.now();
          const body = await ask(`${KALSHI}/markets?series_ticker=${encodeURIComponent(series)}&status=open&limit=1000${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`);
          if (body == null) break;
          pages += 1;
          const page = parseMarketsPage(body);
          listed.push(...page.markets.map((m) => ({ m, readAt })));
          cursor = page.cursor;
          if (!cursor) {
            finished = true;
            break;
          }
        }
        if (!finished && pages < MAKER_RULE.maxPagesPerSeries) break; // out of time or refused: this series is retried next run (same day)
        const fee = await ask(`${KALSHI}/series/${encodeURIComponent(series)}`);
        if (fee != null) await keepFee(sql, series, day, fee);
        const orders: PaperOrder[] = listed.filter(({ m, readAt: at }) => qualifies(m, at)).map(({ m, readAt: at }) => orderOf(m, at, day));
        const step: { sample: Sample; write: PaperOrder[] } = afterSeries(sample, series, orders);
        wrote += await writeOrders(sql, step.write);
        sample = step.sample;
        await kvSet(sql, SAMPLE_KEY, sample);
      }
      notes.push(`sample ${day}: ${sample.done.length} of ${sample.done.length + sample.missed.length} series read, ${sample.orders} orders${sample.capped ? `, ${sample.capped} over the day's cap` : ""}`);
    }

    // 2. The fee schedule of every series with an open order, once per New York day.
    if (left()) {
      const today = nyParts(deps.now()).day;
      const due = (await sql.query(
        `select distinct m.series from maker_markets m where m.tape_state in ('waiting', 'reading')
         and not exists (select 1 from maker_series_fees f where f.series = m.series and f.ny_day = $1::date) order by 1 limit 20`,
        [today],
      )) as Array<{ series: string }>;
      for (const { series } of due) {
        if (!left()) break;
        const body = await ask(`${KALSHI}/series/${encodeURIComponent(series)}`);
        if (body != null) await keepFee(sql, series, today, body);
      }
    }

    // 3. Markets past their stored close: ask Kalshi for their close (100 a request) and start the tape read once closed.
    if (left()) {
      const due = (await sql.query(`select ticker from maker_markets where tape_state = 'waiting' and close_at < to_timestamp($1 / 1000.0) order by close_at limit 100`, [deps.now()])) as Array<{ ticker: string }>;
      if (due.length) {
        const body = await ask(`${KALSHI}/markets?limit=100&tickers=${due.map((d) => encodeURIComponent(d.ticker)).join(",")}`);
        if (body != null) {
          const { markets } = parseMarketsPage(body);
          for (const m of markets) {
            if (m.closeAt == null) continue;
            const closed = !["active", "open"].includes(m.status) && m.closeAt <= deps.now();
            await sql.query(`update maker_markets set close_at = to_timestamp($2 / 1000.0), tape_state = case when $3 then 'reading' else tape_state end where ticker = $1 and tape_state = 'waiting'`, [m.ticker, m.closeAt, closed]);
          }
        }
      }
    }

    // 4. Tapes: each closed market's trades from its first order to its close, page by page, resumable.
    let tapeRows = 0;
    await sql.query(`update maker_markets set tape_state = 'incomplete' where tape_state = 'reading' and close_at < to_timestamp($1 / 1000.0) - make_interval(days => ${MAKER_RULE.tapeDeadlineDays})`, [deps.now()]);
    while (left()) {
      const [m] = (await sql.query(`select ticker, extract(epoch from first_placed)::bigint as lo, extract(epoch from close_at)::bigint as hi, cursor from maker_markets where tape_state = 'reading' order by close_at limit 1`)) as Array<{ ticker: string; lo: number; hi: number; cursor: string }>;
      if (!m) break;
      const body = await ask(`${KALSHI}/markets/trades?ticker=${encodeURIComponent(m.ticker)}&min_ts=${Number(m.lo)}&max_ts=${Number(m.hi)}&limit=1000${m.cursor ? `&cursor=${encodeURIComponent(m.cursor)}` : ""}`);
      if (body == null) break;
      const trades = parseKalshiTrades(body, m.ticker);
      if (trades.length) {
        await sql.query(
          `insert into maker_tape (ticker, trade_id, at, yes_price, size, taker_side)
           select $1, trade_id, to_timestamp(at / 1000.0), yes_price, size, taker_side from jsonb_to_recordset($2::jsonb) as x(trade_id text, at float8, yes_price float8, size float8, taker_side text)
           on conflict do nothing`,
          [m.ticker, JSON.stringify(trades.map((t) => ({ trade_id: t.tradeId, at: t.at, yes_price: t.yesPrice, size: t.size, taker_side: t.takerSide })))],
        );
        tapeRows += trades.length;
      }
      const next = typeof (body as { cursor?: unknown }).cursor === "string" ? String((body as { cursor: string }).cursor) : "";
      await sql.query(`update maker_markets set cursor = $2, trades = trades + $3, read_at = now(), tape_state = case when $2 = '' then 'done' else 'reading' end where ticker = $1`, [m.ticker, next, trades.length]);
    }
    if (tapeRows) notes.push(`${tapeRows} tape trades stored`);

    await deps.saveRefusals(sql).catch(() => undefined);
    // 5. The status, kept for the pages; the verdict once, never rewritten.
    const status = makerStatus(await gradedOrders(sql), deps.now());
    const cap = await capRule(sql);
    await kvSet(sql, STATUS_KEY, { at: new Date(deps.now()).toISOString(), ...status, cap });
    if (status.state !== "collecting") await sql.query(`insert into kv (key, value, at) values ($1, $2::jsonb, now()) on conflict (key) do nothing`, [VERDICT_KEY, JSON.stringify({ at: new Date(deps.now()).toISOString(), ...status, cap })]);
    const note = `kalshi maker paper: ${notes.length ? `${notes.join("; ")}; ` : ""}${makerLine(status)}`;
    return { ok: !refused, ran: true, dry: false, note, ms: deps.now() - t0, requests, wrote, status, cap };
  } catch (error) {
    return { ok: false, ran: false, dry: !!opts.dry, note: `kalshi maker paper failed: ${error instanceof Error ? error.message.slice(0, 200) : "unknown"}`, ms: deps.now() - t0 };
  }
}

async function keepFee(sql: Sql, series: string, day: string, body: unknown): Promise<void> {
  const { parseSeriesMeta } = await import("../kalshi-sources.ts");
  const meta = parseSeriesMeta(body);
  if (!meta || !meta.feeType) return;
  await sql.query(
    `insert into maker_series_fees (series, ny_day, fee_type, multiplier) values ($1, $2::date, $3, $4) on conflict (series, ny_day) do nothing`,
    [series, day, meta.feeType, meta.feeMultiplier],
  );
}

/** Writes the day's orders (one per market per New York day; never rewritten) and their markets. Returns how many were new. */
async function writeOrders(sql: Sql, orders: readonly PaperOrder[]): Promise<number> {
  if (!orders.length) return 0;
  const json = JSON.stringify(orders.map((o) => ({ ticker: o.ticker, ny_day: o.nyDay, series: o.series, event: o.event, category: o.category, placed: o.placedAt, price: o.price, close: o.closeAt })));
  const rows = (await sql.query(
    `insert into maker_orders (ticker, ny_day, series, event, category, placed_at, price, close_at)
     select ticker, ny_day::date, series, event, category, to_timestamp(placed / 1000.0), price, to_timestamp(close / 1000.0)
     from jsonb_to_recordset($1::jsonb) as x(ticker text, ny_day text, series text, event text, category text, placed float8, price float8, close float8)
     on conflict (ticker, ny_day) do nothing returning ticker`,
    [json],
  )) as unknown[];
  await sql.query(
    `insert into maker_markets (ticker, series, event, first_placed, close_at)
     select ticker, series, event, to_timestamp(placed / 1000.0), to_timestamp(close / 1000.0)
     from jsonb_to_recordset($1::jsonb) as x(ticker text, series text, event text, placed float8, close float8)
     on conflict (ticker) do update set close_at = greatest(maker_markets.close_at, excluded.close_at)
       where maker_markets.tape_state = 'waiting'`,
    [json],
  );
  return rows.length;
}
