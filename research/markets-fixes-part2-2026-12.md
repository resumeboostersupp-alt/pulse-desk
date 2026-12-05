# Markets audit fixes, part 2 (2026-12-05)

Patches for the items in `research/audit-markets-tabs-2026-12.md` that need a file another agent was editing
when part 1 was done: `src/components/desk.tsx`, `src/lib/ledger.server.ts`, `src/lib/market.functions.ts`,
`src/components/live-monitor.tsx`, `migrations/`, `src/lib/cheap-growth*`, `src/components/cheap-growth.tsx`.

Each patch names the file, the exact text to find and the text to put in its place. The "old" texts were copied
from the working tree on 2026-12-05; if a file has moved on since, find the same lines by their content. The logic
lives in part-1 files wherever it could (`src/lib/nyse-session.ts`, `src/lib/challenge.ts`,
`src/lib/portfolio-readings.ts`, `src/lib/signals.ts`, `src/lib/holdings.ts`), so most patches here are a call.

After applying: `npx tsc --noEmit`, then the tests listed at the end of part 1 plus the screen/ledger tests.

---

## src/lib/ledger.server.ts

### Imports (needed by several patches below)

Add next to the other `@/lib` imports:

```ts
import { creditDistributions, type DayMove, type Distribution } from "@/lib/challenge";
import { closeMinuteOf, isMarketOpen, lastClosedSession, lastSessionOfMonth, newYorkNow } from "@/lib/nyse-session";
```

(If `@/lib/challenge` is already imported, add these names to that import. The compounding itself lives in
`mark()` / `benchGrowth()` in `challenge.ts`.)

### C1 + C2 + C3: the challenge is marked on the right day's prices, the yardstick compounds every session, dividends are paid

`portfolioNow()` (part 1) now re-reads once the newest closed session is past, never keeps an unfinished bar, and
returns `dayMoves` (each of the last 60 sessions) and `distributions` (dividends per share by ex-date).
`mark()` accepts the list of moves and compounds every session since the last mark; `creditDistributions()` pays
dividends into cash. Tests: `src/lib/challenge-bench.test.ts`, `src/lib/portfolio-readings.test.ts`.

1. In `runChallenge`, old:

```ts
  let day = meta.day;
  let benchMove: number | null = null;
  let what = "";
```

new:

```ts
  let day = meta.day;
  // One session's move, or every session's move since the last mark (compounded by mark(); audit C2).
  let benchMove: number | null | DayMove[] = null;
  // Dividends the funds paid, by ex-date (audit C3).
  let payouts: Distribution[] = [];
  let what = "";
  // The average stock's move on every stored session after `after`, up to the newest one.
  const stockMoves = async (after: string): Promise<DayMove[]> =>
    (await sql<{ day: string; move: number | null }>`select day::text as day, avg(ret1) as move from screen_days where day > ${after}::date and day <= ${meta.day}::date group by day`)
      .filter((row) => row.move != null && Number.isFinite(Number(row.move)))
      .map((row) => ({ day: row.day, move: Number(row.move) }));
  const lastMarked = read<Account>("challenge")?.history.at(-1)?.day ?? meta.day;
```

2. Old:

```ts
    for (const fund of now.funds) prices.set(fund.symbol, fund.price);
    day = now.asOf > meta.day ? now.asOf : meta.day;
    benchMove = now.dayMove;
```

new:

```ts
    // A fund read older than the newest stored session would mark today with an older session's prices, and every
    // later run would then say "up to date" (audit C1). Wait for the read to catch up instead.
    if (now.asOf < meta.day) return `challenge waits for fund prices of ${meta.day} (the read is from ${now.asOf})`;
    for (const fund of now.funds) prices.set(fund.symbol, fund.price);
    day = now.asOf;
    benchMove = now.dayMoves;
    payouts = now.distributions;
```

3. Old (the winners branch, first of two copies):

```ts
    asOf = plays.asOf;
    const [avg] = await sql<{ move: number | null }>`select avg(ret1) as move from screen_days where day = ${meta.day}::date`;
    benchMove = avg?.move == null ? null : Number(avg.move);
```

new:

```ts
    asOf = plays.asOf;
    benchMove = await stockMoves(lastMarked);
```

4. Old:

```ts
    account = applySplits(account, prices, moved, day);
  }
```

new:

```ts
    account = applySplits(account, prices, moved, day);
    // Dividends since the last mark go to cash; the yardstick's adjusted closes already include them (audit C3).
    if ((account.rule ?? "winners") === "funds") account = creditDistributions(account, payouts, day);
  }
```

5. Old (the second copy, "Until the switch happens"):

```ts
    const [avg] = await sql<{ move: number | null }>`select avg(ret1) as move from screen_days where day = ${meta.day}::date`;
    benchMove = avg?.move == null ? null : Number(avg.move);
    day = meta.day;
```

new:

```ts
    benchMove = await stockMoves(lastMarked);
    day = meta.day;
```

### C4 (and M24 in part): the Screener's "since this scan began" compounds daily returns over 5 consecutive sessions

In `screenBoard`, old:

```ts
  const graded = await sql<Record<string, number | null>>`
    with later as (
      select surge, plunge, high63, low63, close, lead(close, ${SCREEN_HORIZON}) over (partition by symbol order by day) as then_close from screen_days
    )
    select count(*) as n, count(*) filter (where then_close > close) as up, avg(then_close / close - 1) as avg,
      count(*) filter (where surge) as surge_n, count(*) filter (where surge and then_close > close) as surge_up, avg(then_close / close - 1) filter (where surge) as surge_avg,
      count(*) filter (where plunge) as plunge_n, count(*) filter (where plunge and then_close > close) as plunge_up, avg(then_close / close - 1) filter (where plunge) as plunge_avg,
      count(*) filter (where high63) as high_n, count(*) filter (where high63 and then_close > close) as high_up, avg(then_close / close - 1) filter (where high63) as high_avg,
      count(*) filter (where low63) as low_n, count(*) filter (where low63 and then_close > close) as low_up, avg(then_close / close - 1) filter (where low63) as low_avg
    from later where then_close is not null`;
```

new (stored closes are raw, so a split inside the window graded as a crash; `lead` counted rows, not sessions):

```ts
  // Each flag is graded on the next five STORED SESSIONS' own daily returns, compounded (a split does not disturb a
  // day's own return), and only when the stock has a row on each of the five sessions that follow (audit C4).
  // The five lead() terms are SCREEN_HORIZON (5); change both together.
  const graded = await sql<Record<string, number | null>>`
    with sessions as (select day, row_number() over (order by day) as k from (select distinct day from screen_days) d),
    rows as (
      select s.symbol, s.day, x.k, s.surge, s.plunge, s.high63, s.low63, s.ret1 from screen_days s join sessions x on x.day = s.day
    ),
    later as (
      select surge, plunge, high63, low63,
        (1 + lead(ret1, 1) over w) * (1 + lead(ret1, 2) over w) * (1 + lead(ret1, 3) over w) * (1 + lead(ret1, 4) over w) * (1 + lead(ret1, 5) over w) - 1 as fwd,
        lead(k, ${SCREEN_HORIZON}) over w - k as span
      from rows window w as (partition by symbol order by day)
    )
    select count(*) as n, count(*) filter (where fwd > 0) as up, avg(fwd) as avg,
      count(*) filter (where surge) as surge_n, count(*) filter (where surge and fwd > 0) as surge_up, avg(fwd) filter (where surge) as surge_avg,
      count(*) filter (where plunge) as plunge_n, count(*) filter (where plunge and fwd > 0) as plunge_up, avg(fwd) filter (where plunge) as plunge_avg,
      count(*) filter (where high63) as high_n, count(*) filter (where high63 and fwd > 0) as high_up, avg(fwd) filter (where high63) as high_avg,
      count(*) filter (where low63) as low_n, count(*) filter (where low63 and fwd > 0) as low_up, avg(fwd) filter (where low63) as low_avg
    from later where fwd is not null and span = ${SCREEN_HORIZON}`;
```

M24 (the rest): this query still scans all of `screen_days` per view. Run `screenBoard()` once at the end of a
successful `collectScreen` and store its result under kv `screen-board`; have the page read kv first and fall
back to the query only when kv is missing or its `day` is older than `max(day)`.

### H1 + H2: the scan counts as done only when it covered the universe, waits for the real close, and never keeps a partial bar

1. Old:

```ts
/** True from the US close (21:00 UTC) until shortly before the next open (13:00 UTC). */
const afterClose = (now: Date) => now.getUTCHours() >= 21 || now.getUTCHours() < 13;

/** The session a run belongs to: today's once it has closed, otherwise the one before. */
const sessionDay = (now: Date) => new Date(now.getTime() - (now.getUTCHours() >= 21 ? 0 : 86400000)).toISOString().slice(0, 10);
```

new:

```ts
/** Minutes after the New York close before the day's bars are read as final (the closing auction prints by then). */
const SETTLE_MINUTES = 20;
/**
 * True from 20 minutes after the New York close (1 pm on a half day) until 9:00 the next session morning, and all
 * day on weekends and holidays. New York time, so it does not shift with daylight saving (audit H2).
 */
const afterClose = (now: Date) => {
  const { day, minute } = newYorkNow(now.getTime());
  const close = closeMinuteOf(day);
  return close == null || minute < 9 * 60 || minute >= close + SETTLE_MINUTES;
};

/** The session a run belongs to: the newest one that has closed. On a Saturday this is Friday, not Saturday. */
const sessionDay = (now: Date) => lastClosedSession(now.getTime(), SETTLE_MINUTES);
```

Note: `collectEntries` uses `sessionDay` and has a weekend branch (`const weekend = [0, 6].includes(...)`). With
the new `sessionDay` a weekend run belongs to Friday, which is already written, so the coins' weekend levels stop
being written. If coin levels should still be written every UTC day, give coins their own day:
`const day = weekendCoins ? new Date().toISOString().slice(0, 10) : sessionDay(now)`; decide before applying.

2. In `collectScreen`, old:

```ts
  if (!force) {
    if (!afterClose(new Date())) return "scan waits for the close";
    // On a weekend the newest session is already stored, so the run log is the guard.
    const recent = await sql<{ n: number }>`select count(*) as n from collector_runs where note like '%scan stored%' and at > now() - interval '20 hours'`;
    if (recent[0]?.n) return "scan done today";
  }
  const { universe } = await import("@/lib/universe-data");
  const bars = await recentBars(universe.markets.map((m) => m.s));
```

new:

```ts
  const { universe } = await import("@/lib/universe-data");
  // A forced scan during the session would store partial bars as closes (audit H2).
  if (isMarketOpen(Date.now())) return "scan refused: the market is open, so today's bars are not closes";
  const want = lastClosedSession(Date.now(), SETTLE_MINUTES);
  if (!force) {
    if (!afterClose(new Date())) return "scan waits for the close";
    // Done only when the session is stored for most of the universe, not when a run merely said so (audit H1).
    const [have] = await sql<{ n: number }>`select count(*)::int as n from screen_days where day = ${want}::date`;
    if ((have?.n ?? 0) >= Math.floor(universe.markets.length * 0.8)) return "scan done today";
    // A short or failed scan is retried, at most once an hour.
    const recent = await sql<{ n: number }>`select count(*) as n from collector_runs where note like '%scan stored%' and at > now() - interval '1 hour'`;
    if (recent[0]?.n) return "scan retries within the hour";
  }
  const bars = await recentBars(universe.markets.map((m) => m.s));
```

3. Still in `collectScreen`, old:

```ts
  for (const [symbol, { closes, day }] of bars) {
    const m = metricsAt(closes, closes.length - 1);
    if (!m) continue;
    const flags = Object.fromEntries(SCREENS.map((screen) => [screen.id, screen.flag(m)])) as Record<ScreenId, boolean>;
    rows.push([symbol, day, m.close, m.ret1, m.ret5, m.ret20, m.z, flags.surge, flags.plunge, flags.high, flags.low]);
  }
  await insertMany(sql, "insert into screen_days (symbol, day, close, ret1, ret5, ret20, z, surge, plunge, high63, low63)", "on conflict do nothing", 11, rows, ["", "::date", "::float8", "::float8", "::float8", "::float8", "::float8", "::boolean", "::boolean", "::boolean", "::boolean"]);
  return `scan stored ${rows.length} of ${universe.markets.length}`;
```

new:

```ts
  // The newest session is written with "do update" (a partial bar stored earlier is replaced by the close), and up
  // to nine earlier sessions the scan missed are filled in with "do nothing" (audit H1). Bars after `want` are not
  // final and are dropped.
  const backfill: unknown[][] = [];
  for (const [symbol, { closes, days }] of bars) {
    let end = days.length - 1;
    while (end >= 0 && days[end] > want) end--;
    for (let k = Math.max(0, end - 9); k <= end; k++) {
      const m = metricsAt(closes, k);
      if (!m) continue;
      const flags = Object.fromEntries(SCREENS.map((screen) => [screen.id, screen.flag(m)])) as Record<ScreenId, boolean>;
      (k === end ? rows : backfill).push([symbol, days[k], m.close, m.ret1, m.ret5, m.ret20, m.z, flags.surge, flags.plunge, flags.high, flags.low]);
    }
  }
  const casts = ["", "::date", "::float8", "::float8", "::float8", "::float8", "::float8", "::boolean", "::boolean", "::boolean", "::boolean"];
  const cols = "insert into screen_days (symbol, day, close, ret1, ret5, ret20, z, surge, plunge, high63, low63)";
  await insertMany(sql, cols, "on conflict (symbol, day) do update set close = excluded.close, ret1 = excluded.ret1, ret5 = excluded.ret5, ret20 = excluded.ret20, z = excluded.z, surge = excluded.surge, plunge = excluded.plunge, high63 = excluded.high63, low63 = excluded.low63", 11, rows, casts);
  await insertMany(sql, cols, "on conflict do nothing", 11, backfill, casts);
  return `scan stored ${rows.length} of ${universe.markets.length}${backfill.length ? `, ${backfill.length} earlier rows filled in` : ""}`;
```

Check first that `metricsAt(closes, k)` reads only `closes[0..k]` (it is index-based today) and that `screen_days`
has a unique key on `(symbol, day)` (the `on conflict do nothing` relies on one). The Screener's grading (C4) needs
consecutive sessions, which the backfill supplies.

4. `gradeEntries` has the same UTC-hour rule. Old:

```ts
        const final = !/-USD$/.test(symbol) && clock.getUTCHours() >= 21;
```

new:

```ts
        const final = !/-USD$/.test(symbol) && lastClosedSession(clock.getTime(), SETTLE_MINUTES) === newYorkNow(clock.getTime()).day;
```

### H3: the run stops starting steps when its time is spent, and the run row is always written

In `runCollector`, old:

```ts
  let ok = true;
  const step = async (name: string, work: () => Promise<string>) => {
    try {
```

new (use the collector's limit from `src/lib/function-limits.ts`; `RUN_BUDGET_MS` below is a placeholder name for
whatever that file exports for the collector function, minus a margin for the final insert):

```ts
  let ok = true;
  const deadline = started + RUN_BUDGET_MS;
  const step = async (name: string, work: () => Promise<string>) => {
    // A step that would start with under 10 seconds left is skipped and named, so the run row says what was missed.
    if (Date.now() > deadline - 10_000) {
      notes.push(`${name} skipped: out of time`);
      return;
    }
    try {
```

and wrap the steps so the row is written even when the host is about to stop the function: put every
`await step(...)` line inside `try { ... } finally { const ms = Date.now() - started; await sql\`insert into
collector_runs ...\`; }` (moving the existing insert into the `finally`).

### M7: plays are graded from the ranking's month-end close to the next month-end close

In `gradePlays`, old:

```ts
  const ready = open.filter((row) => Date.parse(end.day!) - Date.parse(String(asDetail(row.detail).from)) >= 27 * 86400000);
```

new:

```ts
  // From the ranking month's last session to the next month's last session (audit M7).
  const span = (row: Open) => {
    const asOf = String(asDetail(row.detail).asOf ?? row.slot).slice(0, 7);
    const from = lastSessionOfMonth(`${asOf}-01`);
    const next = new Date(Date.UTC(Number(asOf.slice(0, 4)), Number(asOf.slice(5, 7)), 1)).toISOString().slice(0, 10);
    return { from, to: lastSessionOfMonth(next) };
  };
  const ready = open.filter((row) => end.day! >= span(row).to);
```

and, old:

```ts
    const from = String(detail.from);
    const picks = (detail.symbols as string[]) ?? [];
    const moveOf = (symbol: string): { move: number; carried: boolean } | null => {
      const series = bars.get(symbol);
      if (!series) return null;
      const i0 = series.days.findIndex((day) => day >= from);
      if (i0 < 0) return null;
      // A stock whose prices stop early was acquired or delisted: it is counted at its last price.
      const carried = Date.parse(end.day!) - Date.parse(series.day) > 5 * 86400000;
      return { move: series.closes[series.closes.length - 1] / series.closes[i0] - 1, carried };
    };
```

new:

```ts
    const { from, to } = span(row);
    const picks = (detail.symbols as string[]) ?? [];
    const moveOf = (symbol: string): { move: number; carried: boolean } | null => {
      const series = bars.get(symbol);
      if (!series) return null;
      // The close on the ranking month-end (or the last before it) and on the next month-end (or the last before it).
      // (The project's TypeScript lib is ES2022, which has no findLastIndex.)
      let i0 = -1;
      let i1 = -1;
      series.days.forEach((day, k) => {
        if (day <= from) i0 = k;
        if (day <= to) i1 = k;
      });
      if (i0 < 0 || i1 <= i0) return null;
      // A stock whose prices stop early was acquired or delisted: it is counted at its last price.
      const carried = series.days[i1] < to;
      return { move: series.closes[i1] / series.closes[i0] - 1, carried };
    };
```

and in the `settle(...)` details change `to: end.day,` to `to,`. (`recentBars` reads 6 months, which still covers
both month-ends for any list graded within four months.)

### M15: the spikes list retries until every big mover was looked up

Old:

```ts
  const [have] = await sql<{ n: number }>`select count(*) as n from kv where key = 'spikes' and value->>'day' = ${meta.day}`;
  if (have?.n) return "spikes up to date";
```

new:

```ts
  // Done when every big mover was read, or after three tries for the session (audit M15).
  const [have] = await sql<{ checked: number | null; moved: number | null; tries: number | null }>`select (value->>'checked')::int as checked, (value->>'moved')::int as moved, coalesce((value->>'tries')::int, 1) as tries from kv where key = 'spikes' and value->>'day' = ${meta.day}`;
  if (have && (have.moved == null || (have.checked ?? 0) >= have.moved || (have.tries ?? 1) >= 3)) return "spikes up to date";
```

and old:

```ts
  await sql`insert into kv (key, value, at) values ('spikes', ${JSON.stringify({ day: meta.day, checked: read, rows })}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`;
```

new:

```ts
  await sql`insert into kv (key, value, at) values ('spikes', ${JSON.stringify({ day: meta.day, checked: read, moved: moved.length, tries: (have?.tries ?? 0) + 1, rows })}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`;
```

### M25: one collector run at a time

Old:

```ts
  const [last] = await sql<{ age: number | null }>`select extract(epoch from (now() - max(at))) as age from collector_runs`;
  if (last?.age != null && Number(last.age) < minutes * 60) return { ran: false };
  // Two callers can arrive together; the second sees this marker and stands down.
  await sql`insert into collector_runs (ok, ms, note) values (true, 0, 'started')`;
```

new (one atomic statement claims the run, the same pattern as `props-gate-turn`):

```ts
  // Check-then-insert let two callers both pass. One statement claims the turn: only one caller gets a row back.
  const claimed = await sql.query(`insert into kv (key, value, at) values ('collector-turn', 'true'::jsonb, now()) on conflict (key) do update set at = excluded.at where kv.at < now() - make_interval(mins => $1) returning key`, [minutes]);
  if (!claimed.length) return { ran: false };
  await sql`insert into collector_runs (ok, ms, note) values (true, 0, 'started')`;
```

### M26: entry levels are graded on the five sessions after their day

Old:

```ts
        const result = ((await getJson(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?interval=1d&range=1mo`)) as
```

new:

```ts
        const result = ((await getJson(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?interval=1d&range=3mo`)) as
```

and old:

```ts
        const after = bars.filter((bar) => bar.day > String(detail.day)).slice(0, ENTRY_HORIZON);
```

new:

```ts
        // The fetched bars must reach back to the level's own day, or the first sessions after it are missing.
        if (!bars.length || bars[0].day > String(detail.day)) continue;
        const after = bars.filter((bar) => bar.day > String(detail.day)).slice(0, ENTRY_HORIZON);
```

### L16: coin entry levels are anchored on a finished UTC day

In `collectEntries`, old:

```ts
    const series = history.get(quote.feed!);
```

new:

```ts
    // A coin's newest daily bar is the running UTC day: a low reached before the levels are written must not count
    // as a fill later (audit L16). recentRanges carries no dates, so the bar is dropped by the clock: before 00:00 UTC
    // ends, Yahoo's last coin bar is today's.
    const raw = history.get(quote.feed!);
    const series = raw && quote.kind === "crypto" ? raw.slice(0, -1) : raw;
```

### L17: the `slot like 'day|%'` check and `price_points` growth

Needs a migration (not editable in part 1): `create index if not exists estimates_kind_slot_prefix on estimates (kind, slot text_pattern_ops);`
and a retention job for `price_points` (for example keep 400 days, deleting older rows once a day in
`runCollector`). Also pre-compute the `trackRecord` price-point counts into kv once a run instead of aggregating
`price_points` on every page load.

---

## src/lib/market.functions.ts

### H7: Patterns is computed once per session, not per page load

Wrap `scanSetups`'s body in a kv-backed memo keyed by `lastClosedSession(Date.now())` (and the UTC day for coins):
read kv `setups` first; when its `day` equals the newest closed session return it; otherwise compute as now, write
`{ day, at, rows }` to kv and return. Better still, run it in the collector after the scan and only read kv here.

### M27: Patterns are read on closes only

In `scanSetups`, old:

```ts
        const parsed = await barsOf(item.yahoo);
        if (!parsed) return;
```

new:

```ts
        const got = await barsOf(item.yahoo);
        if (!got) return;
        // An unfinished session's bar is not a close (audit M27); src/lib/signals.ts finishedBars drops it.
        const parsed = { ...got, bars: finishedBars(got.bars, item.kind, Date.now(), lastClosedSession(Date.now())).bars };
```

and do the same for `spyBars` and `btcBars` at the top (`finishedBars(bars, "equity" | "crypto", ...)`). Add the
last kept bar's date to `Setup` (`day: string | null`) so the page can print it (see desk M27 below). Imports:
`import { finishedBars } from "@/lib/signals"; import { lastClosedSession } from "@/lib/nyse-session";`

### L2: TON's "last print" is the candle's own time

In `coinbaseBars`, old:

```ts
  return { price: last, change: prev ? last / prev - 1 : 0, asOf: Math.floor(Date.now() / 60000) * 60000, bars };
```

new (Coinbase candles are `[time, low, high, open, close, volume]` with `time` in seconds at the candle's start):

```ts
  // The newest candle's own start time, not the time of this read: a stale feed must not look fresh (audit L2).
  const newestStart = Array.isArray(raw[0]) && Number.isFinite(Number(raw[0][0])) ? Number(raw[0][0]) * 1000 : null;
  return { price: last, change: prev ? last / prev - 1 : 0, asOf: newestStart ?? Math.floor(Date.now() / 60000) * 60000, bars };
```

(Check the order of `raw` first: if the function sorts candles oldest first, use the last element's time.)

### L3

Already handled by the other agent (`ADDED_FX_YAHOO` lookup in the series reader). Check that the four original
FX ids (`USDJPY` and the rest) also go through the board's `c.yahoo` mapping, not `${id}=X`.

### M4

The server cache (`BOARD_TTL_MS`) is in. The client side (pause polling while hidden) is a desk patch below.

---

## src/components/desk.tsx

### M10 + L6: adding a holding uses the shared rule (cap with a message, the visitor's own date)

Import: change `import { parseHoldings, type Holding } from "@/lib/holdings";` to
`import { addHolding as addHoldingTo, parseHoldings, type Holding } from "@/lib/holdings";`

Old:

```ts
  const addHolding = (market: { id: string; symbol: string; name: string; kind: Quote["kind"] }, paid: number) => {
    if (!(paid > 0)) return;
    saveHoldings((cur) => (cur.some((h) => h.id === market.id) ? cur : [...cur, { id: market.id, symbol: market.symbol, name: market.name, kind: market.kind, paid: Number(paid.toFixed(paid < 20 ? 4 : 2)), since: new Date().toISOString().slice(0, 10) }]));
  };
```

new:

```ts
  const [holdingNote, setHoldingNote] = useState<string | null>(null);
  const addHolding = (market: { id: string; symbol: string; name: string; kind: Quote["kind"] }, paid: number) => {
    // The cap is checked when adding, so nothing shown is dropped on reload; the date is the visitor's own (audit M10, L6).
    saveHoldings((cur) => {
      const { list, refused } = addHoldingTo(cur, market, paid);
      setHoldingNote(refused);
      return list;
    });
  };
```

and show `holdingNote` (when not null) as a small `text-down` line at the top of the Holdings tab.

### M1 + M2 (+ M3): the single-asset header shows the live price and "–" instead of 0.00

After the line

```ts
  const livePrice = selected ? (board?.find((row) => row.id === selected.id)?.price ?? series?.price ?? null) : null;
```

add:

```ts
  // The header follows the board as it streams; before anything is known it shows "–", never 0.00 (audit M1, M2).
  const headPrice = livePrice != null && livePrice > 0 ? livePrice : selected && selected.price > 0 ? selected.price : null;
  const headChange = selected ? (board?.find((row) => row.id === selected.id)?.change ?? series?.change ?? (selected.price > 0 ? selected.change : null)) : null;
```

Old:

```tsx
                      {fmt(series?.price ?? selected.price)}
                      <span
                        className={`ml-2 text-sm ${(series?.change ?? selected.change) >= 0 ? "text-up" : "text-down"}`}
                      >
                        {pct(series?.change ?? selected.change)}
                      </span>
```

new:

```tsx
                      {headPrice != null ? fmt(headPrice) : "–"}
                      <span className={`ml-2 text-sm ${(headChange ?? 0) >= 0 ? "text-up" : "text-down"}`}>
                        {headPrice != null && headChange != null && Number.isFinite(headChange) ? pct(headChange) : "–"}
                      </span>
```

Old (the "I hold this" button):

```tsx
                            disabled={!((series?.price ?? selected.price) > 0)}
                            onClick={() => {
                              addHolding(selected, series?.price ?? selected.price);
```

new:

```tsx
                            disabled={headPrice == null}
                            onClick={() => {
                              if (headPrice != null) addHolding(selected, headPrice);
```

Also `<PriceTarget symbol={selected.symbol} price={series?.price ?? selected.price} />` →
`price={headPrice ?? 0}` only if PriceTarget already treats 0 as unknown; otherwise skip rendering it while
`headPrice == null`.

M3, old (Today, "Unusual days"):

```tsx
onClick={() => onOpen({ id: row.symbol, symbol: row.symbol, name: market?.n ?? row.symbol, kind: "equity", price: row.close, change: row.ret1 })}
```

new:

```tsx
onClick={() => onOpen({ id: row.symbol, symbol: row.symbol, name: market?.n ?? row.symbol, kind: "equity", price: 0, change: 0 })}
```

(`openMarket` already prefers the board row; with M2 the header shows "–" until the series loads, instead of the
stored close as if it were the price now.) Do the same wherever the Screener rows open a market with their stored
`close`/`ret1`.

### M4 (client): no board polling while the browser tab is hidden

In the 15-second polling effect, old:

```ts
    const id = window.setInterval(() => {
      if (polling.current) return;
```

new:

```ts
    const id = window.setInterval(() => {
      // A hidden browser tab does not need prices every 15 seconds (audit M4).
      if (polling.current || document.hidden) return;
```

### M5: Today's "Biggest moves" leaves out quotes from before the current session

Old:

```ts
  const movers = [...(board ?? [])].filter((quote) => quote.price && Number.isFinite(quote.change)).sort((a, b) => Math.abs(b.change) - Math.abs(a.change)).slice(0, 6);
```

new:

```ts
  // A stock's move from Friday must not rank beside a coin's move from this morning (audit M5): an equity quote counts
  // only when it is from the newest session (today's once it has opened, else the last closed one).
  const sessionStart = (() => {
    const day = lastClosedSession(now, 0);
    return Date.parse(`${isMarketOpen(now) ? newYorkNow(now).day : day}T00:00:00Z`);
  })();
  const movers = [...(board ?? [])]
    .filter((quote) => quote.price && Number.isFinite(quote.change) && (quote.kind === "crypto" || (quote.asOf != null && quote.asOf >= sessionStart)))
    .sort((a, b) => Math.abs(b.change) - Math.abs(a.change))
    .slice(0, 6);
```

(Import `isMarketOpen, lastClosedSession, newYorkNow` from `@/lib/nyse-session`. `now` is the component's clock prop.)

### L1: the tab's "as of" is the latest print, not the alphabetically first

Old:

```ts
  const stamp = board?.find((quote) => quote.kind === kind && quote.asOf)?.asOf;
```

new:

```ts
  const stamp = (board ?? []).filter((quote) => quote.kind === kind && quote.asOf).reduce<number | null>((max, quote) => (max == null || quote.asOf! > max ? quote.asOf! : max), null);
```

### L4: crypto's change column says what it is

Old:

```tsx
                  <th className="px-4 py-2 text-right font-medium">Vs prior close</th>
```

new (PriceBook knows its kind through its props; use the prop that carries it):

```tsx
                  <th className="px-4 py-2 text-right font-medium">{kind === "crypto" ? "Since 00:00 UTC" : "Vs prior close"}</th>
```

### H5: the Screener refetches and says which session its lists are from

1. Refetch the screener when its tab opens and every 10 minutes while it is open: move the screener fetch out of
`refresh()` into an effect keyed on `tab === "screener"` with `setInterval(..., 10 * 60_000)` (skip while
`document.hidden`).
2. Old:

```tsx
                      <span className="font-mono text-xs text-primary">{rows.length} today</span>
```

new:

```tsx
                      <span className="font-mono text-xs text-primary">{rows.length} on {board.day}</span>
```

3. Above the lists, when `board.day < lastClosedSession(Date.now(), 20)`, show: "These lists are from the
{board.day} close; {n} later session(s) have not been scanned yet." (`sessionsBetween(board.day, lastClosedSession(...))`).

### H6: Patterns does not hang on "Checking whether the S&P is above its 50-day"

1. Old: `  const [spyBars, setSpyBars] = useState<Series["bars"] | null>(null);`
   new:

```ts
  const [spyBars, setSpyBars] = useState<Series["bars"] | null>(null);
  const [spyFailed, setSpyFailed] = useState(false);
```

2. Old:

```ts
      fetchSeries({ data: { id: "SPY", kind: "equity", symbol: "SPY", name: "S&P 500 ETF" } }).then((spy) => setSpyBars(spy.bars)).catch(() => setSpyBars(null)),
```

new:

```ts
      fetchSeries({ data: { id: "SPY", kind: "equity", symbol: "SPY", name: "S&P 500 ETF" } })
        .then((spy) => {
          setSpyBars(spy.bars);
          setSpyFailed(false);
        })
        .catch(() => {
          setSpyBars(null);
          setSpyFailed(true);
        }),
```

3. Pass `spyFailed={spyFailed}` to `<Setups>` and on to `<BuyStatus failed={spyFailed} ...>`. In `BuyStatus`, old:

```tsx
  if (!market) return <p className="text-sm text-muted">Checking whether the S&P is above its 50-day.</p>;
```

new:

```tsx
  if (!market && !failed) return <p className="text-sm text-muted">Checking whether the S&P is above its 50-day.</p>;
  if (!market) {
    return (
      <section className="rounded-xl border border-border bg-surface px-5 py-5">
        <p className="text-xs uppercase tracking-wider text-muted">Pattern only, not tested to work</p>
        <h2 className="mt-1 text-2xl font-semibold">No stock rule beat its base rate.</h2>
        <p className="mt-2 text-sm text-down">The S&P series did not load, so whether it is above its 50-day is not known here.</p>
        {blocked.length > 0 && <p className="mt-4 text-sm font-medium">{blocked.length} names match the old pullback; they are listed under each group below. They are not buys.</p>}
      </section>
    );
  }
```

### C5 + M28: the crypto block says only what is true

Import `pullbackMarketDown` from `@/lib/signals`.

Old:

```tsx
        <h2 className="mt-1 text-xl font-semibold">{coins.length ? `${coins.length} passed` : "No crypto passes"}</h2>
```

new (`analyze` never returns `stance: "enter"`, so `coins` and `entries` are always empty; audit M28):

```tsx
        <h2 className="mt-1 text-xl font-semibold">No crypto rule has passed a test</h2>
```

Delete the `{!!coins.length && ( ... )}` block under it and the `{flagged}` / `entries` parts of `BuyStatus`, with
`const entries = ...` and `const coins = ...` in `Setups` (dead code; nothing on screen changes).

Old:

```tsx
            <p className="mt-4 text-sm">These coins are pullbacks, but Bitcoin is under its 50-day. Not buys.</p>
```

new (audit C5: the sentence was shown whatever Bitcoin was doing):

```tsx
            <p className="mt-4 text-sm">
              {coinsBlocked.every(pullbackMarketDown)
                ? "These coins are pullbacks, but Bitcoin is under its 50-day. Not buys."
                : coinsBlocked.some(pullbackMarketDown)
                  ? "These coins match the pullback pattern; for those marked “Pullback, market down”, Bitcoin is under its 50-day. The pattern did not beat its base rate when tested. Not buys."
                  : "These coins match the pullback pattern, which did not beat its base rate when tested. Not buys."}
            </p>
```

### M27: Patterns rows show their bar date

After the market.functions M27 patch adds `day` to `Setup`, show it in `SetupFacts` (or next to `s.last`):
`{s.day ? <span className="text-muted"> close of {s.day}</span> : null}`, and change the copy "a close above the
50-day" only if rows can still carry an unfinished bar (they cannot once the patch is in).

### M16: the Screener says what actually failed

(Spikes and the challenge were fixed in part 1.) Old:

```tsx
        {result.unavailable && <p className="mt-3 text-sm text-down">No database is attached, so scans cannot be stored. {result.unavailable}</p>}
```

new:

```tsx
        {result.unavailable && <p className="mt-3 text-sm text-down">The stored scans could not be read: {result.unavailable}</p>}
```

The same wording fix applies to the Plays line `No database is attached, so rankings cannot be stored.` when its
`unavailable` carries a message.

### M29: the Screener's history line says what it was measured on

Old:

```tsx
                      On ten years of {screenResults.names} large markets: higher
```

new:

```tsx
                      On ten years of {screenResults.names} of today's largest markets (a sample of survivors, about a quarter of them funds, unlike the stocks scanned here): higher
```

### M23: Live keeps its connections across tab switches

Render the Live page always and hide it when another tab is open, instead of unmounting it:
replace the `tab === "live" ? (<LiveMonitor ... />) :` branch with nothing, and add after the tab switch
`<div hidden={tab !== "live"}><LiveMonitor ... /></div>`; or lift `useLivePrices` into `Desk` and pass its state down.

### L5: the one-second clock re-renders only what prints ages

Move `const [now, setNow] = useState(...)` and its `setInterval` into a small `useNow()` hook and call it inside
the components that print ages (Today, PriceBook rows, Live). Remove `now` from `Desk` so the Screener, Setups and
Live sorts are not recomputed every second.

### L8: "On the list over a year" can show

Old:

```tsx
{pick.months === 1 ? "New this month" : pick.months > 12 ? "On the list over a year" : `On the list ${pick.months} months`}
```

new (the count stops at 12 with the two-year range it is read from):

```tsx
{pick.months === 1 ? "New this month" : pick.months >= 12 ? "On the list a year or more" : `On the list ${pick.months} months`}
```

### L15: the exploder study loads only when opened

Old: `import { ExploderStudy } from "@/components/exploder-study";`
new:

```ts
const ExploderStudy = lazy(() => import("@/components/exploder-study").then((m) => ({ default: m.ExploderStudy })));
```

(add `lazy, Suspense` to the React import) and wrap its use in `<Suspense fallback={<p className="text-sm text-muted">Loading the study…</p>}>`.

### L18: the unused growth prop

Remove `loadGrowth` from the market.functions import, `const fetchGrowth = useServerFn(loadGrowth);`,
`const [growth, setGrowth] = useState<GrowthHit[] | null>(null);`, the `growth={growth}` prop on `<Setups>`, and
`growth` / `growth: GrowthHit[] | null;` from `Setups`' props.

---

## src/lib/cheap-growth.ts / src/components/cheap-growth.tsx

### L9

Guard `signed(price / x - 1)` with `Number.isFinite` (render "–"), and pass the row's `live` flag to the growth
table's "Live" tooltip so a last print is not called live. (These files were being rewritten in part 1; apply to
whatever the new code calls the same values.)

---

## migrations/

### L17

See the ledger L17 note: one index migration and a retention rule for `price_points`.
