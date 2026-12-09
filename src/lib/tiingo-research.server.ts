// Tiingo on the deployed server, research only (tiingo round, 2026-12-09; rules and licence reading in
// tiingo-research.ts and research/tiingo-terms.md). Three things, all behind /api/jobs (CRON_SECRET) and all switched
// off until asked for:
//
//   probe    /api/jobs?tiingo=probe: at most 9 small requests that say what the key can do (history start, tickers that
//            no longer trade, adjusted closes, dividends and splits, intraday, fundamentals, crypto, FX, any rate-limit
//            headers). Kept in kv "tiingo-probe" as facts only: field names, dates, counts, statuses. No price is kept
//            by the probe and no key is ever written anywhere.
//   history  the collector step "tiingo history" (and /api/jobs?tiingo=run): the public supported-tickers file once,
//            then one ticker's daily bars a request in the frame's fixed random order (tiingo_frame), kept gzipped in
//            tiingo_bars. NEVER SERVED: no page, route or server function reads tiingo_bars; only the registered
//            tests' own scorer will (register family tiingo-2026-12-09).
//   health   tiingoHealth: "key found: yes/no; looked for NAMES", the licence line, the quota and the store's counts.
//
// ONE READER, POLITE. Every request goes through politeFetch (one at a time per host, a refusal holds the host), is
// taken from the quota in api_quota BEFORE it is made (migration 0052's table; rows id "tiingo" by hour and day,
// "tiingo-symbols" and "tiingo-kb" by month; caps are 80% of the plan's stated limits, tiingo-research.ts capsFor), and
// a 403, 429 or challenge pauses every Tiingo request for a day. A 401 stops the step until it is switched on again.
// The key goes only in the Authorization header, never in a URL, a log, a note or a stored row.
import { gunzipSync, gzipSync } from "node:zlib";
import type { Sql } from "./db.ts";
import { politeFetch } from "./polite-fetch.ts";
import { claimRun, finishRun, holderName } from "./run-lock.ts";
import { API, EMPTY_RUN_STOP, HISTORY_START, LIST_MEMBER, LIST_URL, PLANS, REFUSAL_PAUSE_MS, SAMPLE_TARGET, TICKER_TRIES, TIINGO_LICENCE, buildFrame, capsFor, findTiingoKey, keyLine, newState, packBars, parseListLine, parsePrices, progressText, quotaPeriods, unpackBars, type Bar, type Caps, type FrameRow, type HistoryState, type ListRow, type Pack, type PlanId } from "./tiingo-research.ts";

export const STATE_KEY = "tiingo-history";
export const PROBE_KEY = "tiingo-probe";
export const CLAIM_KEY = "tiingo-history-claim";
/** A ticker is not started with less than this left in the pass. */
export const TICKER_FLOOR_MS = 20_000;
/** The list file (one zip, a few megabytes) is not started with less than this left. */
export const LIST_FLOOR_MS = 40_000;
/** The pause between two tickers. */
export const TICKER_GAP_MS = 1_500;
export const MAX_LIST_BYTES = 60 * 1024 * 1024;
export const MAX_PRICE_BYTES = 12 * 1024 * 1024;

type FetchLike = (url: string, init: { headers?: Record<string, string>; timeoutMs?: number }) => Promise<Response>;
export type TiingoDeps = {
  /** Default: politeFetch. Tests pass a stub; nothing here ever calls the global fetch directly. */
  fetch?: FetchLike;
  env?: Record<string, string | undefined>;
  now?: () => number;
  gapMs?: number;
};

const asJson = <T,>(v: unknown): T => (typeof v === "string" ? (JSON.parse(v) as T) : (v as T));
const sleep = (ms: number) => (ms > 0 ? new Promise((r) => setTimeout(r, ms)) : Promise.resolve());
const envOf = (deps: TiingoDeps) => deps.env ?? (typeof process !== "undefined" ? process.env : {});
const getter = (deps: TiingoDeps): FetchLike => deps.fetch ?? ((url, init) => politeFetch(url, init));

export async function readState(sql: Sql): Promise<HistoryState | null> {
  const [row] = await sql<{ value: unknown }>`select value from kv where key = ${STATE_KEY}`;
  return row ? { ...newState(), ...asJson<Partial<HistoryState>>(row.value) } : null;
}
async function saveState(sql: Sql, s: HistoryState, now: number): Promise<void> {
  s.updatedAt = new Date(now).toISOString();
  await sql`insert into kv (key, value, at) values (${STATE_KEY}, ${JSON.stringify(s)}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`;
}

/** Switches the history step on or off (/api/jobs?mode=tiingo-on|tiingo-off). Switching on clears a key refusal; nothing stored is touched. */
export async function setTiingoMode(sql: Sql, on: boolean, now: number = Date.now()): Promise<HistoryState> {
  const s = (await readState(sql)) ?? newState();
  s.on = on;
  if (on) s.keyRefused = false;
  await saveState(sql, s, now);
  return s;
}

/** Sets which plan's limits the caps are taken from (/api/jobs?tiingo=plan&name=...). Starter until the owner says otherwise. */
export async function setTiingoPlan(sql: Sql, plan: string, now: number = Date.now()): Promise<HistoryState | null> {
  if (!(plan in PLANS)) return null;
  const s = (await readState(sql)) ?? newState();
  s.plan = plan as PlanId;
  await saveState(sql, s, now);
  return s;
}

// ---------------------------------------------------------------- the quota (api_quota, migration 0052)

export type Take = { ok: boolean; why: string | null };

/**
 * Takes one request from the hour's and the day's count, and (for a ticker not yet asked for this month) one symbol
 * from the month's. Nothing is taken when any cap is reached. Unlike the keyless readers' quota, a database that does
 * not answer means NO request: this store has no need to run blind.
 */
export async function takeTiingo(sql: Sql, caps: Caps, symbol: string | null, now: number): Promise<Take> {
  const p = quotaPeriods(now);
  try {
    const [kb] = await sql<{ used: number }>`select used from api_quota where id = 'tiingo-kb' and win = 'month' and period = ${p.month}`;
    if (kb && Number(kb.used) >= caps.kbPerMonth) return { ok: false, why: `this month's download cap of ${Math.round(caps.kbPerMonth / 1000)} MB is reached` };
    let fresh = false;
    if (symbol) {
      const [seen] = await sql<{ n: number }>`select 1 as n from tiingo_asked where month = ${p.month} and ticker = ${symbol}`;
      fresh = !seen;
      if (fresh) {
        const [used] = await sql<{ used: number }>`select used from api_quota where id = 'tiingo-symbols' and win = 'month' and period = ${p.month}`;
        if (used && Number(used.used) >= caps.symbolsPerMonth) return { ok: false, why: `this month's cap of ${caps.symbolsPerMonth} different symbols is reached` };
      }
    }
    await sql`delete from api_quota where id = 'tiingo' and win = 'hour' and period < ${new Date(now - 48 * 3600_000).toISOString().slice(0, 13)}`;
    const [hour] = await sql<{ used: number }>`select used from api_quota where id = 'tiingo' and win = 'hour' and period = ${p.hour}`;
    if (hour && Number(hour.used) >= caps.perHour) return { ok: false, why: `this hour's cap of ${caps.perHour} requests is reached` };
    const day = await sql<{ used: number }>`insert into api_quota (id, win, period, used, cap) values ('tiingo', 'day', ${p.day}, 1, ${caps.perDay}) on conflict (id, win, period) do update set used = api_quota.used + 1, cap = excluded.cap, updated_at = now() where api_quota.used < excluded.cap returning used`;
    if (!day.length) return { ok: false, why: `today's cap of ${caps.perDay} requests is reached` };
    await sql`insert into api_quota (id, win, period, used, cap) values ('tiingo', 'hour', ${p.hour}, 1, ${caps.perHour}) on conflict (id, win, period) do update set used = api_quota.used + 1, cap = excluded.cap, updated_at = now()`;
    if (symbol && fresh) {
      await sql`insert into tiingo_asked (month, ticker) values (${p.month}, ${symbol}) on conflict do nothing`;
      await sql`insert into api_quota (id, win, period, used, cap) values ('tiingo-symbols', 'month', ${p.month}, 1, ${caps.symbolsPerMonth}) on conflict (id, win, period) do update set used = api_quota.used + 1, cap = excluded.cap, updated_at = now()`;
    }
    return { ok: true, why: null };
  } catch {
    return { ok: false, why: "the quota table did not answer, so nothing was asked" };
  }
}
async function noteKb(sql: Sql, caps: Caps, bytes: number, now: number): Promise<void> {
  const kb = Math.max(1, Math.ceil(bytes / 1000));
  await sql`insert into api_quota (id, win, period, used, cap) values ('tiingo-kb', 'month', ${quotaPeriods(now).month}, ${kb}, ${caps.kbPerMonth}) on conflict (id, win, period) do update set used = api_quota.used + excluded.used, cap = excluded.cap, updated_at = now()`.catch(() => undefined);
}

export async function quotaNow(sql: Sql, plan: string, now: number = Date.now()): Promise<{ plan: string; caps: Caps; hour: number; day: number; symbolsMonth: number; kbMonth: number }> {
  const p = quotaPeriods(now);
  const rows = await sql<{ id: string; win: string; used: number }>`select id, win, used from api_quota where (id = 'tiingo' and ((win = 'hour' and period = ${p.hour}) or (win = 'day' and period = ${p.day}))) or (id in ('tiingo-symbols', 'tiingo-kb') and win = 'month' and period = ${p.month})`.catch(() => []);
  const of = (id: string, win: string) => Number(rows.find((r) => r.id === id && r.win === win)?.used ?? 0);
  return { plan: PLANS[plan as PlanId]?.name ?? "Starter", caps: capsFor(plan), hour: of("tiingo", "hour"), day: of("tiingo", "day"), symbolsMonth: of("tiingo-symbols", "month"), kbMonth: of("tiingo-kb", "month") };
}

// ---------------------------------------------------------------- one request

type Got = { kind: "ok"; text: string; bytes: number; headers: Headers } | { kind: "refused"; status: number } | { kind: "key"; status: number } | { kind: "missing"; status: number } | { kind: "failed"; why: string } | { kind: "quota"; why: string };

/** One request to Tiingo, counted first. `symbol` is the ticker it spends from the month's symbols, if any. */
async function ask(sql: Sql, s: HistoryState, url: string, symbol: string | null, deps: TiingoDeps, opts: { keyed: boolean; timeoutMs: number; maxBytes: number; binary?: boolean }): Promise<Got & { body?: Buffer }> {
  const now = (deps.now ?? Date.now)();
  if (s.keyRefused && opts.keyed) return { kind: "key", status: 401 };
  if (s.pausedUntil && Date.parse(s.pausedUntil) > now) return { kind: "refused", status: 0 };
  const token = opts.keyed ? findTiingoKey(envOf(deps)) : null;
  if (opts.keyed && !token) return { kind: "failed", why: "no key found" };
  const caps = capsFor(s.plan);
  const take = await takeTiingo(sql, caps, symbol, now);
  if (!take.ok) return { kind: "quota", why: take.why ?? "quota" };
  let res: Response;
  try {
    res = await getter(deps)(url, { headers: { Accept: opts.binary ? "application/zip" : "text/csv, application/json", "User-Agent": "PulseDesk/1.0 (research)", ...(token ? { Authorization: `Token ${token}` } : {}) }, timeoutMs: opts.timeoutMs });
  } catch (e) {
    return { kind: "failed", why: e instanceof Error && /abort|timeout|timed out/i.test(`${e.name} ${e.message}`) ? "timed out" : "did not answer" };
  }
  if (res.status === 401) {
    s.keyRefused = true;
    s.note = "Tiingo answered 401: the key was not accepted";
    return { kind: "key", status: 401 };
  }
  if (res.status === 403 || res.status === 418 || res.status === 429 || res.status === 451) {
    s.pausedUntil = new Date(now + REFUSAL_PAUSE_MS).toISOString();
    s.pauseWhy = `Tiingo answered ${res.status}`;
    return { kind: "refused", status: res.status };
  }
  if (res.status === 404) return { kind: "missing", status: 404 };
  if (res.status !== 200) return { kind: "failed", why: `answered ${res.status}` };
  const body = Buffer.from(await res.arrayBuffer());
  await noteKb(sql, caps, body.length, now);
  s.kb += Math.ceil(body.length / 1000);
  if (body.length > opts.maxBytes) return { kind: "failed", why: `answer of ${Math.round(body.length / 1e6)} MB is larger than this step reads` };
  if (opts.binary) return { kind: "ok", text: "", bytes: body.length, headers: res.headers, body };
  const text = body.toString("utf8");
  if (/^\s*</.test(text)) return { kind: "failed", why: "answered a web page, not data" };
  return { kind: "ok", text, bytes: body.length, headers: res.headers };
}

// ---------------------------------------------------------------- the list and the frame

async function readList(sql: Sql, s: HistoryState, deps: TiingoDeps): Promise<string> {
  const now = deps.now ?? Date.now;
  const got = await ask(sql, s, LIST_URL, null, deps, { keyed: false, timeoutMs: 30_000, maxBytes: MAX_LIST_BYTES, binary: true });
  if (got.kind !== "ok" || !got.body) return got.kind === "refused" ? "the ticker list was refused; no Tiingo request for a day" : got.kind === "quota" ? `the ticker list waits: ${got.why}` : `the ticker list was not read (${"why" in got ? got.why : `status ${"status" in got ? got.status : "?"}`})`;
  const rows: ListRow[] = [];
  const { eachLine } = await import("./revgrowth-zip.server.ts");
  await eachLine(got.body, LIST_MEMBER, (line) => {
    const r = parseListLine(line);
    if (r) rows.push(r);
  });
  const { frame, counts } = buildFrame(rows);
  if (!frame.length) return `the ticker list held ${rows.length} rows and none fit the frame; nothing stored`;
  // The frame is written once. A later list (a new month's) only ADDS tickers at the end of the order it gives them:
  // a position already handed out never moves, so the sample read so far stays a prefix.
  const [{ n: have }] = await sql<{ n: number }>`select count(*)::int as n from tiingo_frame`;
  if (!Number(have)) {
    for (let i = 0; i < frame.length; i += 2000) {
      await sql`
        insert into tiingo_frame (pos, ticker, exchange, venue, start_day, end_day, delisted)
        select r.pos, r.ticker, r.exchange, r.venue, r.start::date, r."end"::date, r.delisted
        from jsonb_to_recordset(${JSON.stringify(frame.slice(i, i + 2000))}::jsonb) as r(pos int, ticker text, exchange text, venue text, start text, "end" text, delisted boolean)
        on conflict do nothing`;
    }
  }
  s.counts = counts;
  s.listDay = counts.listDay;
  s.listReadAt = new Date(now()).toISOString();
  s.stage = "fill";
  return `ticker list read: ${rows.length} rows, ${counts.kept} in the frame (${counts.delisted} no longer trading, ${counts.live} trading)`;
}

async function storeBars(sql: Sql, ticker: string, bars: readonly Bar[], bytes: number): Promise<void> {
  const body = gzipSync(Buffer.from(JSON.stringify(packBars(ticker, bars)), "utf8")).toString("base64");
  await sql`
    insert into tiingo_bars (ticker, first_day, last_day, n, body, bytes)
    values (${ticker}, ${bars[0].date}::date, ${bars[bars.length - 1].date}::date, ${bars.length}, decode(${body}, 'base64'), ${bytes})
    on conflict (ticker) do update set first_day = excluded.first_day, last_day = excluded.last_day, n = excluded.n, body = excluded.body, bytes = excluded.bytes, fetched_at = now()`;
}

/** A stored ticker's bars. For the registered tests' scorer ONLY: never call this from a page, a route or a server function a page uses. */
export async function storedBars(sql: Sql, ticker: string): Promise<Bar[] | null> {
  const [row] = await sql<{ body: unknown }>`select body from tiingo_bars where ticker = ${ticker}`;
  return row ? unpackBars(JSON.parse(gunzipSync(Buffer.from(row.body as Uint8Array)).toString("utf8")) as Pack) : null;
}

export type TiingoRun = { note: string; state: HistoryState | null };

/**
 * One pass of the history step. `until` is when the pass must end; `maxTickers` caps the tickers asked for (the
 * collector asks for a few a pass, a call of its own for as many as fit). One line back for the run log.
 */
export async function runTiingoHistory(sql: Sql, opts: { until: number; source: string; maxTickers?: number; deps?: TiingoDeps }): Promise<TiingoRun> {
  const deps = opts.deps ?? {};
  const now = deps.now ?? Date.now;
  const s = await readState(sql);
  if (!s || !s.on) return { note: "tiingo history off (switch on with /api/jobs?mode=tiingo-on)", state: s };
  if (s.keyRefused) return { note: "tiingo history stopped: Tiingo did not accept the key (401); switch on again once the key is right", state: s };
  if (s.pausedUntil && Date.parse(s.pausedUntil) > now()) return { note: `tiingo history paused until ${s.pausedUntil.slice(0, 16)}Z (${s.pauseWhy ?? "refused"})`, state: s };
  if (!findTiingoKey(envOf(deps))) return { note: `tiingo history not run: ${keyLine(envOf(deps)).text}`, state: s };
  if (s.stage === "done") return { note: "tiingo history: every frame ticker has been asked for", state: s };
  const holder = holderName(`tiingo ${opts.source}`, now());
  if (!(await claimRun(sql, { key: CLAIM_KEY, holder, staleMinutes: 7 }))) return { note: "tiingo history waits: another pass holds it", state: s };
  const notes: string[] = [];
  try {
    if (s.stage === "list") {
      if (opts.until - now() < LIST_FLOOR_MS) return { note: `tiingo history waits for a pass with ${LIST_FLOOR_MS / 1000} s free to read the ticker list`, state: s };
      notes.push(await readList(sql, s, deps));
      await saveState(sql, s, now());
      if (s.stage === "list") return { note: `tiingo history: ${notes.join("; ")}`, state: s };
    }
    let asked = 0;
    let stored = 0;
    let stop: string | null = null;
    const today = new Date(now()).toISOString().slice(0, 10);
    while (asked < (opts.maxTickers ?? Infinity) && opts.until - now() >= TICKER_FLOOR_MS) {
      const [row] = await sql<{ pos: number; ticker: string; tries: number }>`select pos, ticker, tries from tiingo_frame where status = 'todo' order by pos limit 1`;
      if (!row) {
        s.stage = "done";
        break;
      }
      if (asked) await sleep(deps.gapMs ?? TICKER_GAP_MS);
      const q = new URLSearchParams({ startDate: HISTORY_START, endDate: today, format: "csv" });
      const got = await ask(sql, s, `${API}/tiingo/daily/${encodeURIComponent(row.ticker)}/prices?${q}`, row.ticker, deps, { keyed: true, timeoutMs: Math.max(8_000, Math.min(25_000, opts.until - now() - 6_000)), maxBytes: MAX_PRICE_BYTES });
      if (got.kind === "quota") { stop = `waits: ${got.why}`; break; }
      if (got.kind === "refused") { stop = `stopped: Tiingo answered ${got.status}; no Tiingo request for a day`; break; }
      if (got.kind === "key") { stop = "stopped: Tiingo did not accept the key (401)"; break; }
      asked++;
      const bars = got.kind === "ok" ? parsePrices(got.text) : null;
      if (got.kind === "ok" && bars && bars.length) {
        await storeBars(sql, row.ticker, bars, got.bytes);
        await sql`update tiingo_frame set status = 'stored', at = now() where pos = ${row.pos}`;
        s.stored++;
        s.emptyRun = 0;
        stored++;
      } else if (got.kind === "missing" || (got.kind === "ok" && bars && !bars.length)) {
        // Tiingo's own note: some listed tickers are kept without prices. Written down, counted, never asked again.
        await sql`update tiingo_frame set status = 'empty', at = now() where pos = ${row.pos}`;
        s.empty++;
        s.emptyRun++;
        if (s.emptyRun >= EMPTY_RUN_STOP) {
          s.on = false;
          s.note = `${EMPTY_RUN_STOP} tickers in a row had no prices`;
          stop = `switched itself off: ${s.note}; look at /api/jobs?tiingo=status, then /api/jobs?tiingo=retry-empty and mode=tiingo-on`;
          break;
        }
      } else {
        const tries = Number(row.tries) + 1;
        const failed = tries >= TICKER_TRIES;
        await sql`update tiingo_frame set tries = ${tries}, status = ${failed ? "failed" : "todo"}, at = now() where pos = ${row.pos}`;
        if (failed) s.failed++;
        stop = `partial: ${row.ticker} ${got.kind === "failed" ? got.why : "was not readable"}`;
        break;
      }
      await saveState(sql, s, now());
    }
    await saveState(sql, s, now());
    const done = s.stored + s.empty;
    notes.push(`${stored} ticker${stored === 1 ? "" : "s"} stored this pass (${asked} asked); ${s.stored} stored and ${s.empty} empty of ${s.counts?.kept ?? 0}${done >= SAMPLE_TARGET ? "; the sample the tests wait for is complete" : ""}`);
    return { note: `tiingo history${stop ? ` ${stop}` : ""}: ${notes.join("; ")}`, state: s };
  } catch (e) {
    s.note = e instanceof Error ? e.message.slice(0, 200) : "unknown";
    await saveState(sql, s, now()).catch(() => undefined);
    return { note: `tiingo history failed: ${s.note}`, state: s };
  } finally {
    await finishRun(sql, holder, CLAIM_KEY).catch(() => undefined);
  }
}

/** Puts every ticker written down as empty or failed back in the queue (after a run of empties was looked at). */
export async function retryEmpty(sql: Sql, now: number = Date.now()): Promise<string> {
  const back = await sql<{ pos: number }>`update tiingo_frame set status = 'todo', tries = 0 where status in ('empty', 'failed') returning pos`;
  const s = (await readState(sql)) ?? newState();
  s.empty = 0;
  s.failed = 0;
  s.emptyRun = 0;
  if (s.stage === "done") s.stage = "fill";
  await saveState(sql, s, now);
  return `${back.length} tickers put back in the queue`;
}

// ---------------------------------------------------------------- the probe

export type ProbeStep = { id: string; what: string; status: number | null; ok: boolean; ms: number; bytes: number; found: Record<string, string | number | boolean | null>; note: string | null };
export type Probe = { at: string; key: { found: boolean; lookedFor: readonly string[] }; steps: ProbeStep[]; rateHeaders: Record<string, string>; summary: string };

const RATE_HEADER = /rate|limit|remaining|quota|retry-after|x-request/i;

/**
 * What the key can do, from the deployed server: one request each. Facts only are kept (field names, dates, counts,
 * statuses): no price, no key. Stops at the first refusal. Runs whether or not the history step is on, but is counted
 * in the same quota and honours the same pause.
 */
export async function probeTiingo(sql: Sql, deps: TiingoDeps = {}): Promise<Probe> {
  const now = deps.now ?? Date.now;
  const key = keyLine(envOf(deps));
  const s = (await readState(sql)) ?? newState();
  const steps: ProbeStep[] = [];
  const rateHeaders: Record<string, string> = {};
  const from = new Date(now() - 9 * 86_400_000).toISOString().slice(0, 10);
  let halted: string | null = null;
  const step = async (id: string, what: string, url: string, symbol: string | null, read: (text: string) => Record<string, string | number | boolean | null>, keyed = true): Promise<void> => {
    if (halted) return;
    const t0 = now();
    const got = await ask(sql, s, url, symbol, deps, { keyed, timeoutMs: 15_000, maxBytes: keyed ? 2_000_000 : MAX_LIST_BYTES, binary: !keyed });
    const base = { id, what, ms: now() - t0, bytes: got.kind === "ok" ? got.bytes : 0 };
    if (got.kind === "ok") {
      got.headers.forEach((v, k) => {
        if (RATE_HEADER.test(k)) rateHeaders[k.toLowerCase()] = v.slice(0, 80);
      });
      let found: Record<string, string | number | boolean | null> = {};
      let note: string | null = null;
      try {
        found = keyed ? read(got.text) : {};
      } catch {
        note = "answered, but not in the documented shape";
      }
      steps.push({ ...base, status: 200, ok: true, found, note });
      return;
    }
    if (got.kind === "refused" || got.kind === "key") halted = got.kind === "key" ? "the key was not accepted (401)" : `Tiingo refused (${got.status || "paused"})`;
    if (got.kind === "quota") halted = got.why;
    steps.push({ ...base, status: "status" in got ? got.status || null : null, ok: false, found: {}, note: got.kind === "missing" ? "not found (404): not offered on this plan, or no such item" : got.kind === "failed" ? got.why : got.kind === "quota" ? got.why : halted });
  };
  const arr = (t: string) => {
    const j = JSON.parse(t) as unknown;
    return Array.isArray(j) ? (j as Array<Record<string, unknown>>) : [];
  };
  if (!key.found) halted = key.text;
  await step("test", "the key is accepted", `${API}/api/test`, null, (t) => ({ message: String((JSON.parse(t) as { message?: unknown }).message ?? "").slice(0, 80) }));
  await step("meta", "one ticker's first and last price day", `${API}/tiingo/daily/AAPL`, "AAPL", (t) => {
    const j = JSON.parse(t) as Record<string, unknown>;
    return { startDate: typeof j.startDate === "string" ? j.startDate.slice(0, 10) : null, endDate: typeof j.endDate === "string" ? j.endDate.slice(0, 10) : null, exchange: typeof j.exchangeCode === "string" ? j.exchangeCode : null };
  });
  await step("prices", "a week of daily bars: adjusted close, dividends, splits", `${API}/tiingo/daily/AAPL/prices?startDate=${from}`, "AAPL", (t) => {
    const rows = arr(t);
    const fields = Object.keys(rows[0] ?? {});
    return { rows: rows.length, fields: fields.join(","), adjClose: fields.includes("adjClose"), divCash: fields.includes("divCash"), splitFactor: fields.includes("splitFactor") };
  });
  // A ticker that no longer trades: the first one in the stored frame, when the list has been read.
  const [gone] = await sql<{ ticker: string; end_day: string }>`select ticker, end_day::text as end_day from tiingo_frame where delisted and venue = 'listed' order by pos limit 1`.catch(() => []);
  if (gone) {
    const a = new Date(Date.parse(`${gone.end_day}T00:00:00Z`) - 14 * 86_400_000).toISOString().slice(0, 10);
    await step("delisted", "bars for a ticker that no longer trades", `${API}/tiingo/daily/${encodeURIComponent(gone.ticker)}/prices?startDate=${a}&endDate=${gone.end_day}`, gone.ticker, (t) => ({ rows: arr(t).length, listEndDay: gone.end_day }));
  } else if (!halted) {
    steps.push({ id: "delisted", what: "bars for a ticker that no longer trades", status: null, ok: false, ms: 0, bytes: 0, found: {}, note: "not tried: the ticker list is not stored yet (it is read by the history step's first pass); run the probe again after it" });
  }
  await step("intraday", "intraday (IEX) quote", `${API}/iex/AAPL`, "AAPL", (t) => {
    const r = arr(t)[0] ?? {};
    return { rows: arr(t).length, fields: Object.keys(r).slice(0, 20).join(","), timestamp: typeof r.timestamp === "string" ? r.timestamp.slice(0, 19) : null };
  });
  await step("fundamentals", "daily fundamentals (market value)", `${API}/tiingo/fundamentals/AAPL/daily?startDate=${from}`, "AAPL", (t) => {
    const rows = arr(t);
    return { rows: rows.length, fields: Object.keys(rows[0] ?? {}).join(",") };
  });
  await step("crypto", "crypto top of book", `${API}/tiingo/crypto/top?tickers=btcusd`, "BTCUSD", (t) => ({ rows: arr(t).length }));
  await step("fx", "currency top of book", `${API}/tiingo/fx/top?tickers=eurusd`, "EURUSD", (t) => ({ rows: arr(t).length, fields: Object.keys(arr(t)[0] ?? {}).join(",") }));
  const okIds = steps.filter((x) => x.ok).map((x) => x.id);
  const summary = !key.found ? `Not probed: ${key.text}.` : `${okIds.length} of ${steps.length} probe requests answered (${okIds.join(", ") || "none"})${halted ? `; stopped: ${halted}` : ""}.`;
  const probe: Probe = { at: new Date(now()).toISOString(), key: { found: key.found, lookedFor: key.lookedFor }, steps, rateHeaders, summary };
  await saveState(sql, s, now());
  await sql`insert into kv (key, value, at) values (${PROBE_KEY}, ${JSON.stringify(probe)}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`;
  return probe;
}

export async function readProbe(sql: Sql): Promise<Probe | null> {
  const [row] = await sql<{ value: unknown }>`select value from kv where key = ${PROBE_KEY}`.catch(() => []);
  return row ? asJson<Probe>(row.value) : null;
}

// ---------------------------------------------------------------- health

/** The Tiingo block of /api/health?detail=1. Counts and words only; no price, no key, no outside request. Never throws. */
export async function tiingoHealth(sql: Sql, deps: TiingoDeps = {}): Promise<Record<string, unknown>> {
  const now = (deps.now ?? Date.now)();
  const key = keyLine(envOf(deps));
  try {
    const s = await readState(sql);
    const probe = await readProbe(sql);
    const quota = await quotaNow(sql, s?.plan ?? "starter", now);
    return {
      key: { found: key.found, lookedFor: key.lookedFor },
      licence: TIINGO_LICENCE.line,
      shownOnSite: false,
      on: s?.on ?? false,
      text: `Tiingo: ${key.text}. ${progressText(s, now)}`,
      history: s ? { stage: s.stage, stored: s.stored, empty: s.empty, failed: s.failed, frame: s.counts?.kept ?? 0, delisted: s.counts?.delisted ?? 0, listDay: s.listDay, target: SAMPLE_TARGET, pausedUntil: s.pausedUntil, keyRefused: s.keyRefused, updatedAt: s.updatedAt, leftOut: s.counts?.leftOut ?? null } : null,
      quota: { plan: quota.plan, hour: `${quota.hour} of ${quota.caps.perHour}`, day: `${quota.day} of ${quota.caps.perDay}`, symbolsThisMonth: `${quota.symbolsMonth} of ${quota.caps.symbolsPerMonth}`, megabytesThisMonth: `${Math.round(quota.kbMonth / 1000)} of ${Math.round(quota.caps.kbPerMonth / 1000)}` },
      probe: probe ? { at: probe.at, summary: probe.summary, steps: probe.steps.map((x) => ({ id: x.id, what: x.what, ok: x.ok, status: x.status, found: x.found, note: x.note })), rateHeaders: probe.rateHeaders } : null,
    };
  } catch {
    return { key: { found: key.found, lookedFor: key.lookedFor }, licence: TIINGO_LICENCE.line, shownOnSite: false, text: `Tiingo: ${key.text}. The store is not set up yet (migration tiingo_store).` };
  }
}

export type { FrameRow };
