// Scanning coverage, server side (screener4; rules in screener-scan.ts). No outside host is asked from here: the
// breakdown and Marketstack's fill read stores other steps already wrote. The two-year Yahoo read is a lane of the
// whole-universe read (universe-wide.server.ts readYahooWide), in its host, request shape, pacing and daily ceiling.
import { gunzipSync } from "node:zlib";
import type { Sql } from "./db.ts";
import { nextSession } from "./nyse-calendar.ts";
import { boardOfListing, verdictWord } from "./rating-words.ts";
import { REASON_WORDS } from "./signals/asset-signal.ts";
import { isMiss } from "./buys6/shown.ts";
import { readPacks, writePacks } from "./screener-every.server.ts";
import { DEEP_DONE_CAP, DEEP_DONE_KEY, MIN_CLOSES, OUTSIDE_RECORD_NOTE, YEAR_SPAN_DAYS, marketstackFill, msAdjusted, msScreened, whyNoSummary, type CoverageRow, type WhyNoSummary } from "./screener-scan.ts";

const asJson = <T,>(v: unknown): T => (typeof v === "string" ? (JSON.parse(v) as T) : (v as T));
async function kvGet<T>(sql: Sql, key: string): Promise<T | null> {
  const [r] = await sql<{ value: unknown }>`select value from kv where key = ${key}`.catch(() => []);
  return r ? asJson<T>(r.value) : null;
}
async function kvPut(sql: Sql, key: string, value: unknown): Promise<void> {
  await sql`insert into kv (key, value, at) values (${key}, ${JSON.stringify(value)}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`;
}

// ------------------------------------------------------------------ S1: why no reading

/** Every Screener row with what the breakdown needs (no pack body is read). */
export async function coverageRows(sql: Sql): Promise<CoverageRow[]> {
  const rows = await sql<{ kind: string; day: string | null; verdict: number | null; in_scan: boolean; bars: number; first: string | null; last: string | null; n: number | null; vols: number | null; lr: boolean | null; reseed: boolean | null; yahoo: boolean | null }>`
    select r.kind, r.day::text as day, r.verdict, r.in_scan, r.bars, b.first_day::text as first, b.last_day::text as last, b.n, b.vols,
      (b.long_read is not null) as lr, b.reseed, (u.yahoo is not null and u.yahoo_tries < 3) as yahoo
    from screener_rows r left join universe_bars b on b.symbol = r.symbol left join universe_names u on u.symbol = r.symbol`;
  return rows.map((r) => ({
    kind: String(r.kind ?? "other"), day: r.day ? String(r.day).slice(0, 10) : null, verdict: r.verdict == null ? null : Number(r.verdict), inScan: Boolean(r.in_scan), bars: Number(r.bars ?? 0),
    pack: r.first && r.last ? { first: String(r.first).slice(0, 10), last: String(r.last).slice(0, 10), n: Number(r.n ?? 0), vols: Number(r.vols ?? 0), longRead: Boolean(r.lr), reseed: Boolean(r.reseed) } : null,
    yahoo: Boolean(r.yahoo),
  }));
}

/** The "why no reading" breakdown of the whole Screener (once a lap, beside the header's counts). */
export async function whyNoBreakdown(sql: Sql, last: string, weekFrom: string, now: number): Promise<WhyNoSummary> {
  const rows = await coverageRows(sql);
  const ahead: string[] = [last];
  const sessionsAhead = (k: number) => {
    while (ahead.length <= k) ahead.push(nextSession(ahead[ahead.length - 1]));
    return ahead[k];
  };
  const [o] = await sql<{ n: number }>`select count(*)::int as n from screener_rows where reason like ${`%${OUTSIDE_RECORD_NOTE}%`}`.catch(() => [{ n: 0 }]);
  return whyNoSummary(rows, { last, weekFrom, at: new Date(now).toISOString(), sessionsAhead, outsideRecord: Number(o?.n ?? 0) });
}

// ------------------------------------------------------------------ S2: the two-year read's list

export async function readDeepDone(sql: Sql): Promise<Set<string>> {
  const v = await kvGet<{ symbols?: string[] }>(sql, DEEP_DONE_KEY);
  return new Set(Array.isArray(v?.symbols) ? v.symbols : []);
}
export async function saveDeepDone(sql: Sql, done: Set<string>, now: number): Promise<void> {
  await kvPut(sql, DEEP_DONE_KEY, { at: new Date(now).toISOString(), symbols: [...done].slice(-DEEP_DONE_CAP) });
}

/**
 * The deep lane's next listings: US stocks, ADRs and funds outside the $1B+ scan whose stored year (a long read on
 * record) holds fewer than 210 closes over a full year: they trade on fewer sessions, so two years may hold 210.
 * Stocks and ADRs first, US exchanges before OTC, the best-traded first.
 */
export async function deepList(sql: Sql, target: string, skip: readonly string[], limit: number): Promise<Array<{ symbol: string; yahoo: string; tries: number; venue: "listed" | "otc" }>> {
  return sql<{ symbol: string; yahoo: string; tries: number; venue: "listed" | "otc" }>`
    select u.symbol, u.yahoo, u.yahoo_tries as tries, u.venue from universe_names u
      join universe_bars b on b.symbol = u.symbol join screener_rows r on r.symbol = u.symbol
    where u.venue in ('listed', 'otc') and u.yahoo is not null and u.yahoo_tries < 3 and u.price is not null
      and b.long_read is not null and not b.reseed and b.n < ${MIN_CLOSES} and b.first_day <= ${target}::date - ${YEAR_SPAN_DAYS}::int
      and r.kind in ('stock', 'adr', 'fund') and not r.in_scan and u.symbol <> all(${[...skip]}::text[])
    order by case r.kind when 'fund' then 1 else 0 end, case u.venue when 'listed' then 0 else 1 end, r.dollar_vol desc nulls last, u.symbol limit ${limit}`;
}

/** How many listings the deep lane still has to ask (for the ETA). */
export async function deepBacklog(sql: Sql, target: string, skip: readonly string[]): Promise<number> {
  const [r] = await sql<{ n: number }>`
    select count(*)::int as n from universe_names u join universe_bars b on b.symbol = u.symbol join screener_rows r on r.symbol = u.symbol
    where u.venue in ('listed', 'otc') and u.yahoo is not null and u.yahoo_tries < 3 and u.price is not null
      and b.long_read is not null and not b.reseed and b.n < ${MIN_CLOSES} and b.first_day <= ${target}::date - ${YEAR_SPAN_DAYS}::int
      and r.kind in ('stock', 'adr', 'fund') and not r.in_scan and u.symbol <> all(${[...skip]}::text[])`.catch(() => [{ n: 0 }]);
  return Number(r?.n ?? 0);
}

// ------------------------------------------------------------------ S2: Marketstack's stored history (no request)

export const MS_FILL_KEY = "universe-ms-fill";
/** Listings a call fills (each reads one stored 15-year pack, about 150 kB compressed). */
export const MS_FILL_BATCH = 40;
/** A finished lap is begun again after this many days (volumes stored since are filled then). */
export const MS_FILL_RELAP_DAYS = 30;
export type MsFillState = { after: string; lapStartedAt: string | null; lapDoneAt: string | null; seen: number; volumes: number; closes: number; packs: number; skipped: Record<string, number>; note: string | null };
const newFill = (): MsFillState => ({ after: "", lapStartedAt: null, lapDoneAt: null, seen: 0, volumes: 0, closes: 0, packs: 0, skipped: {}, note: null });

/**
 * One bounded slice: the next listings (in symbol order) that hold both a universe_bars pack and a Marketstack history
 * pack; each pack takes Marketstack's volumes on its own days and, when it holds under 210 closes, Marketstack's older
 * closes (screener-scan.ts marketstackFill). Only while Marketstack's closes pass their accuracy check (`shown`).
 */
export async function fillFromMarketstack(sql: Sql, opts: { until: number; shown: boolean; now?: () => number }): Promise<string> {
  const now = opts.now ?? Date.now;
  if (!opts.shown) return "";
  const s: MsFillState = { ...newFill(), ...((await kvGet<Partial<MsFillState>>(sql, MS_FILL_KEY)) ?? {}) };
  if (s.lapDoneAt && !s.after && now() - Date.parse(s.lapDoneAt) < MS_FILL_RELAP_DAYS * 86_400_000) return "";
  if (!s.after) Object.assign(s, { ...newFill(), lapStartedAt: new Date(now()).toISOString() });
  let filled = 0;
  let vols = 0;
  let closes = 0;
  while (opts.until - now() > 3_000) {
    const list = await sql<{ symbol: string; ms: string; body: Uint8Array }>`
      select b.symbol, m.symbol as ms, m.body from universe_bars b join marketstack_bars m on m.symbol = replace(b.symbol, '-', '.')
      where b.symbol > ${s.after} and m.last_day >= b.first_day order by b.symbol limit ${MS_FILL_BATCH}`;
    if (!list.length) {
      s.after = "";
      s.lapDoneAt = new Date(now()).toISOString();
      break;
    }
    const packs = await readPacks(sql, list.map((r) => String(r.symbol)));
    // The daily rows read after each session (marketstack_eod) carry on past the history pack's last day.
    const eod = new Map<string, Array<{ day: string; close: number; volume: number | null; splitFactor: number }>>();
    for (const e of await sql<{ symbol: string; day: string; close: number; volume: number | null; sf: number }>`
      select symbol, day::text as day, close, volume, split_factor as sf from marketstack_eod where symbol = any(${list.map((r) => String(r.ms))}::text[]) and day > current_date - 800`.catch(() => [])) {
      const k = String(e.symbol);
      if (!eod.has(k)) eod.set(k, []);
      eod.get(k)!.push({ day: String(e.day).slice(0, 10), close: Number(e.close), volume: e.volume == null ? null : Number(e.volume), splitFactor: Number(e.sf) || 1 });
    }
    // sig24: the site's own daily closes, for the short packs that may take older closes: every added day is checked.
    const third = new Map<string, Map<string, number>>();
    const short = [...packs].filter(([, p]) => p.pack.d.length < MIN_CLOSES).map(([k]) => k);
    if (short.length) for (const e of await sql<{ symbol: string; day: string; c: number }>`select symbol, day::text as day, close * adj_factor as c from closes_daily where symbol = any(${short}::text[]) and source not like 'marketstack%'`.catch(() => [])) {
      const k = String(e.symbol);
      if (!third.has(k)) third.set(k, new Map());
      third.get(k)!.set(String(e.day).slice(0, 10), Number(e.c));
    }
    const out: Array<{ symbol: string; pack: import("./screener-every.ts").Pack; longRead: string | null; reseed: boolean }> = [];
    for (const r of list) {
      s.seen++;
      const have = packs.get(String(r.symbol));
      if (!have) continue;
      let rows: ReturnType<typeof msAdjusted>;
      try {
        const p = JSON.parse(gunzipSync(Buffer.from(r.body as Uint8Array)).toString("utf8")) as { d: string[]; c: number[]; vol: Array<number | null>; sf: number[] };
        const byDay = new Map(p.d.map((d, i) => [d, { day: d, close: p.c[i], volume: p.vol?.[i] ?? null, splitFactor: p.sf?.[i] ?? 1 }]));
        for (const e of eod.get(String(r.ms)) ?? []) byDay.set(e.day, e);
        // tabs20: the price screen after the share-basis adjustment (register 2026-12-21-tabs20-history-price-screen)
        const scr = msScreened([...byDay.values()]);
        rows = scr.days;
      } catch {
        s.skipped.unreadable = (s.skipped.unreadable ?? 0) + 1;
        continue;
      }
      const m = marketstackFill(have.pack, rows, third.get(String(r.symbol)) ?? null);
      if (m.why) {
        const k = m.why.startsWith("only") ? "few shared days" : m.why;
        s.skipped[k] = (s.skipped[k] ?? 0) + 1;
        continue;
      }
      if (!m.volumes && !m.closes) continue;
      out.push({ symbol: String(r.symbol), pack: m.pack, longRead: have.longRead, reseed: have.reseed });
      vols += m.volumes;
      closes += m.closes;
    }
    filled += await writePacks(sql, out);
    s.after = String(list[list.length - 1].symbol);
  }
  s.packs += filled;
  s.volumes += vols;
  s.closes += closes;
  s.note = null;
  await kvPut(sql, MS_FILL_KEY, s);
  return filled || s.lapDoneAt === new Date(now()).toISOString() ? `; Marketstack's stored history: ${filled.toLocaleString("en-US")} packs took ${vols.toLocaleString("en-US")} volumes and ${closes.toLocaleString("en-US")} older closes${s.after ? "" : " (lap done)"}` : "";
}

export async function readMsFill(sql: Sql): Promise<MsFillState | null> {
  return kvGet<MsFillState>(sql, MS_FILL_KEY);
}

// ------------------------------------------------------------------ S4: scanning capabilities (store only)

/** The session's BUYs, kept once a session (overwritten by each lap until the next session closes). */
export async function recordBuyDay(sql: Sql, last: string): Promise<number> {
  const { BUY_DAYS_KEY, keepBuyDay } = await import("./screener-scan.ts");
  const rows = await sql<{ symbol: string }>`select symbol from screener_rows where day = ${last}::date and verdict in (1, 2) and kind in ('stock', 'adr', 'fund')`;
  const old = await kvGet<import("./screener-scan.ts").BuyDays>(sql, BUY_DAYS_KEY);
  await kvPut(sql, BUY_DAYS_KEY, keepBuyDay(old, last, rows.map((r) => String(r.symbol))));
  return rows.length;
}

export type ScanRow = { symbol: string; name: string; kind: string; close: number | null; day: string | null; verdict: number | null; reading: string | null; liquidity: string | null; reason: string | null; why: string | null; dollarVol: number | null; /** buys9: the session the BUY word is for, when it is not the row's own close. */ wordDay?: string | null };
async function rowsFor(sql: Sql, symbols: readonly string[]): Promise<Map<string, ScanRow & { ret1: number | null; z: number | null; high52: boolean | null }>> {
  if (!symbols.length) return new Map();
  const got = await sql<{ symbol: string; name: string; kind: string; close: number | null; day: string | null; verdict: number | null; reading: string | null; liquidity: string | null; reason: string | null; why: string | null; dollar_vol: number | null; ret1: number | null; z: number | null; high52: boolean | null }>`
    select symbol, name, kind, close, day::text as day, verdict, reading, liquidity, reason, why, dollar_vol, ret1, z, high52 from screener_rows where symbol = any(${[...symbols]}::text[])`;
  const num = (x: unknown) => (x == null || !Number.isFinite(Number(x)) ? null : Number(x));
  return new Map(got.map((r) => [String(r.symbol), {
    symbol: String(r.symbol), name: String(r.name ?? ""), kind: String(r.kind ?? ""), close: num(r.close), day: r.day ? String(r.day).slice(0, 10) : null, verdict: num(r.verdict), reading: r.reading ?? null,
    liquidity: r.liquidity ?? null, reason: r.reason ?? null, why: r.why ?? null, dollarVol: num(r.dollar_vol), ret1: num(r.ret1), z: num(r.z), high52: r.high52 == null ? null : Boolean(r.high52),
  }]));
}

export type ScansPage = {
  last: string; before: string | null;
  /** buys9: the session the new and dropped BUYs are for: the newest one whose check is finished. */
  buyDay: string;
  /** buys6: what the BUY lists rest on, once. */
  strictNote: string;
  added: ScanRow[]; dropped: Array<ScanRow & { now: string }>;
  session: { day: string; open: boolean; at: string | null; movers: Array<ScanRow & import("./screener-scan.ts").Mover>; priced: number };
  premarket: { day: string | null; at: string | null; rows: Array<ScanRow & { gap: number; price: number; multiple: number }> };
  afterHours: { at: string | null; ref: string | null; rows: Array<ScanRow & { move: number; last: number; mult: number | null; leg: string }> };
  health: import("./screener-scan.ts").ScanHealth[];
};

/** The Screener's "Scans today" view: every list from the stores, the scans' timing and coverage judged now. */
export async function scansPage(sql: Sql, now: number = Date.now()): Promise<ScansPage> {
  const [{ lastClosedSession, previousSession, isSession, newYorkNow, sessionCloseMs, isMarketOpen }, sc, { normaliseSymbol }] = await Promise.all([import("./nyse-calendar.ts"), import("./screener-scan.ts"), import("./screener-every.ts")]);
  const last = lastClosedSession(now, 15);
  // buys6: the new and dropped BUYs are the shown ones (the stricter rule on stocks and ADRs), from the kept sessions.
  const [{ readStrictDays }, { listDay, strictNote, strictOn, wordOf }, { shownRow }] = await Promise.all([import("./buys6/shown.server.ts"), import("./buys6/shown.ts"), import("./buys6/shown-views.ts")]);
  const strict = await readStrictDays(sql);
  const buyDay = listDay(strict, last);
  const nowDay = strictOn(strict, buyDay), wasDay = strict.find((d) => d.day < buyDay) ?? null;
  const before = nowDay && wasDay ? wasDay.day : null;
  const symbolsOf = (d: typeof nowDay) => (d?.names ?? []).map((x) => x[0]);
  const ch = nowDay && wasDay ? sc.buyChanges(symbolsOf(nowDay), symbolsOf(wasDay)) : { added: [], dropped: [] };
  // A new BUY the next close already fails is no BUY on any page.
  ch.added = ch.added.filter((s) => wordOf({ symbol: s, day: buyDay, code: 2 }, strict).code === 2);
  // During the session: the board's stored prices since the open (price_points), against each row's prior close.
  const ny = newYorkNow(now);
  const open = isMarketOpen(now);
  const sessionDay = isSession(ny.day) && ny.minute >= 570 ? ny.day : last;
  const { easternToUtc } = await import("./outside/release-calendar.ts");
  const openIso = new Date(easternToUtc(sessionDay, 9, 30)).toISOString();
  const closeMs = sessionCloseMs(sessionDay) ?? Date.parse(`${sessionDay}T21:00:00Z`);
  const pts = await sql<{ symbol: string; first: number; price: number; at: string }>`
    select symbol, (array_agg(price order by at))[1] as first, (array_agg(price order by at desc))[1] as price, max(at)::text as at
    from price_points where kind in ('equity', 'fund') and at >= ${openIso}::timestamptz and at <= ${new Date(closeMs).toISOString()}::timestamptz group by symbol`.catch(() => []);
  const bySym = new Map<string, { first: number; price: number; at: string }>();
  for (const p of pts) bySym.set(normaliseSymbol(String(p.symbol)), { first: Number(p.first), price: Number(p.price), at: String(p.at) });
  // Before the open and after hours: the two extended-hours scans' stored views.
  const pre = await kvGet<{ day?: string; at?: string; rows?: Array<{ symbol: string; prevClose: number; price: number; gap: number; multiple: number }> }>(sql, "premarket-scan");
  const ah = await kvGet<{ at?: string; p?: string; rows?: Array<{ s: string; ref: number; last: number; move: number; mult: number | null; leg: string }> }>(sql, "after-hours-scan");
  const want = new Set<string>([...ch.added, ...ch.dropped, ...bySym.keys(), ...(pre?.rows ?? []).map((r) => r.symbol), ...(ah?.rows ?? []).map((r) => r.s)]);
  const rows = await rowsFor(sql, [...want].slice(0, 6000));
  const plain = (s: string) => {
    const got = rows.get(s), r = got && shownRow(got, strict);
    return { symbol: s, name: r?.name ?? "", kind: r?.kind ?? "", close: r?.close ?? null, day: r?.day ?? null, verdict: r?.verdict ?? null, reading: r?.reading ?? null, liquidity: r?.liquidity ?? null, reason: r?.reason ?? null, why: r?.why ?? null, dollarVol: r?.dollarVol ?? null, wordDay: r?.wordDay ?? null };
  };
  const movers: ScansPage["session"]["movers"] = [];
  for (const [s, p] of bySym) {
    const r = rows.get(s);
    if (!r || r.close == null) continue;
    // The prior close: the row's close when it is older than the session, else the close before it.
    const prior = r.day && r.day >= sessionDay ? (r.ret1 != null ? r.close / (1 + r.ret1) : null) : r.close;
    if (prior == null) continue;
    const usual = r.ret1 != null && r.z != null && r.z !== 0 ? Math.abs(Math.log(1 + r.ret1) / r.z) : null;
    const m = sc.moverOf({ symbol: s, prior, first: p.first, price: p.price, at: p.at, usual, high52: r.day && r.day >= sessionDay ? null : r.high52 });
    if (m) movers.push({ ...plain(s), ...m });
  }
  movers.sort((a, b) => Math.abs(b.mult ?? b.move * 50) - Math.abs(a.mult ?? a.move * 50) || (a.symbol < b.symbol ? -1 : 1));
  const dropped = ch.dropped.map((s) => {
    const r = plain(s);
    const nowText = r.verdict == null ? (r.why ? `not read now: ${r.why}` : "not read now") : r.verdict === 1 || r.verdict === 2 ? `${verdictWord(boardOfListing("stocks-wide", r.kind), true)} again` : `NOT A BUY now${isMiss(r.verdict) ? `: ${REASON_WORDS[r.verdict]}` : r.reason ? `: ${r.reason}` : ""}`;
    return { ...r, now: r.day && r.day < buyDay ? `no close for ${buyDay} yet` : nowText };
  });
  return {
    last, before, buyDay, strictNote: strictNote(strict, last),
    added: ch.added.map(plain).sort((a, b) => (b.dollarVol ?? 0) - (a.dollarVol ?? 0)),
    dropped: dropped.sort((a, b) => (b.dollarVol ?? 0) - (a.dollarVol ?? 0)),
    session: { day: sessionDay, open, at: pts.map((p) => String(p.at)).sort().pop() ?? null, movers: movers.slice(0, 100), priced: bySym.size },
    premarket: { day: pre?.day ?? null, at: pre?.at ?? null, rows: (pre?.rows ?? []).slice(0, 100).map((r) => ({ ...plain(r.symbol), gap: r.gap, price: r.price, multiple: r.multiple })) },
    afterHours: { at: ah?.at ?? null, ref: ah?.p ?? null, rows: [...(ah?.rows ?? [])].sort((a, b) => Math.abs(b.mult ?? b.move * 50) - Math.abs(a.mult ?? a.move * 50)).slice(0, 100).map((r) => ({ ...plain(r.s), move: r.move, last: r.last, mult: r.mult, leg: r.leg })) },
    health: await scanHealth(sql, now),
  };
}

/** Every scan's timing and coverage for the last closed session, judged now (red: late or shrunk). */
export async function scanHealth(sql: Sql, now: number = Date.now()): Promise<import("./screener-scan.ts").ScanHealth[]> {
  const [{ lastClosedSession, sessionCloseMs, newYorkNow, isSession }, { judgeScan }] = await Promise.all([import("./nyse-calendar.ts"), import("./screener-scan.ts")]);
  const last = lastClosedSession(now, 15);
  const close = sessionCloseMs(last) ?? Date.parse(`${last}T21:00:00Z`);
  const ny = newYorkNow(now);
  const out: import("./screener-scan.ts").ScanHealth[] = [];
  const part = async (work: () => Promise<void>) => {
    try {
      await work();
    } catch {
      /* a store that cannot be read is left out of the list, never shown as fine */
    }
  };
  await part(async () => {
    const [r] = await sql<{ day: string | null; n: number; of: number }>`
      select max(day)::text as day, count(*) filter (where day = ${last}::date)::int as n, count(distinct symbol)::int as of from screen_days where day > ${last}::date - 10`;
    out.push(judgeScan({ id: "main", name: "$1B+ nightly scan (every indicator)", day: r?.day ?? null, last, now, dueAt: close + 4 * 3600_000, lastRun: null, covered: Number(r?.n ?? 0), of: Number(r?.of ?? 0), minShare: 0.95 }));
  });
  await part(async () => {
    const w = await kvGet<{ day?: string; total?: number; measured?: number; startedAt?: string; updatedAt?: string; pausedDay?: string; pausedWhy?: string }>(sql, "screen-wide");
    out.push(judgeScan({ id: "wide", name: "Wider scan (listed stocks and ADRs)", day: w?.day ?? null, last, now, dueAt: close + 8 * 3600_000, lastRun: w?.updatedAt ?? null, tookMs: w?.startedAt && w?.updatedAt ? Date.parse(w.updatedAt) - Date.parse(w.startedAt) : null, covered: w?.measured ?? null, of: w?.total ?? null, minShare: 0.8, paused: w?.pausedDay === ny.day ? (w.pausedWhy ?? "Yahoo refused") : null }));
  });
  await part(async () => {
    const u = await kvGet<{ updatedAt?: string; pausedDay?: string; pauseWhy?: string }>(sql, "universe-wide-state");
    const [r] = await sql<{ n: number; of: number; day: string | null }>`
      select count(*) filter (where price_day >= ${last}::date)::int as n, count(*)::int as of, max(price_day)::text as day from universe_names
      where venue in ('listed', 'otc') and yahoo is not null and yahoo_tries < 3 and price is not null`;
    out.push(judgeScan({ id: "universe", name: "Every-stock daily read (Yahoo, every US listing)", day: r?.day ?? null, last, now, dueAt: close + 15 * 3600_000, lastRun: u?.updatedAt ?? null, covered: Number(r?.n ?? 0), of: Number(r?.of ?? 0), minShare: now >= close + 15 * 3600_000 ? 0.9 : 0, paused: u?.pausedDay === ny.day ? (u.pauseWhy ?? "Yahoo refused") : null }));
  });
  await part(async () => {
    const s = await kvGet<{ lapStartedAt?: string | null; lapDoneAt?: string | null; counts?: { day?: string; rows?: number; readAny?: number } | null; prevRows?: number | null }>(sql, "screener-every-state");
    const stale = s?.lapDoneAt ? now - Date.parse(s.lapDoneAt) > 3 * 3600_000 : true;
    const h = judgeScan({ id: "build", name: "Screener build (every row's figures and reading)", day: s?.counts?.day ?? null, last, now, dueAt: close + 16 * 3600_000, lastRun: s?.lapDoneAt ?? null, tookMs: s?.lapStartedAt && s?.lapDoneAt && Date.parse(s.lapDoneAt) >= Date.parse(s.lapStartedAt) ? Date.parse(s.lapDoneAt) - Date.parse(s.lapStartedAt) : null, covered: s?.counts?.rows ?? null, of: s?.prevRows ?? s?.counts?.rows ?? null, minShare: 0.97 });
    out.push(stale && h.state === "ok" ? { ...h, state: "late", line: `${h.name}: LATE: no lap finished in the last 3 hours.${s?.lapDoneAt ? ` Last lap ${s.lapDoneAt.slice(0, 16).replace("T", " ")} UTC.` : ""}` } : h);
  });
  await part(async () => {
    if (!isSession(ny.day)) return;
    const p = await kvGet<{ day?: string; at?: string; asked?: number; traded?: number }>(sql, "premarket-scan");
    const { easternToUtc } = await import("./outside/release-calendar.ts");
    const due = easternToUtc(ny.day, 9, 15);
    out.push(judgeScan({ id: "premarket", name: "Pre-market movers scan", day: p?.day ?? null, last: ny.day, now, dueAt: due, lastRun: p?.at ?? null, covered: p?.traded ?? null, of: p?.asked ?? null, minShare: 0 }));
  });
  await part(async () => {
    const a = await kvGet<{ at?: string; p?: string; asked?: number; read?: number }>(sql, "after-hours-scan");
    out.push(judgeScan({ id: "afterhours", name: "After-hours movers scan", day: a?.p ?? null, last, now, dueAt: close + 2 * 3600_000, lastRun: a?.at ?? null, covered: a?.read ?? null, of: a?.asked ?? null, minShare: 0 }));
  });
  await part(async () => {
    const f = await kvGet<MsFillState>(sql, MS_FILL_KEY);
    const done = await readDeepDone(sql);
    out.push({ id: "history", name: "History backfill (two-year read, Marketstack's stored history)", state: "ok", lastRun: f?.lapDoneAt ?? f?.lapStartedAt ?? null, took: null, covered: null, of: null,
      line: `History backfill: ${done.size.toLocaleString("en-US")} listings asked two years; Marketstack's stored history ${f ? `${f.packs.toLocaleString("en-US")} packs filled (${f.volumes.toLocaleString("en-US")} volumes, ${f.closes.toLocaleString("en-US")} older closes)${f.lapDoneAt && !f.after ? ", lap done" : ", lap running"}` : "not started"}.` });
  });
  return out;
}
