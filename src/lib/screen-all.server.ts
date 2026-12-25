// "Screen everything": one snapshot of every stored field for every instrument the site carries (screen-all.ts).
//
// READS ONLY THE SITE'S OWN STORE. No outside host is asked from here: the stock lists are built-in modules, and every
// figure is a value another collector step already stored (screen_days, kv). Each part is read on its own and fails
// alone: a part that cannot be read leaves its fields empty and says so in `sources`, never a guess.
//
// LIVE PRICES ARE NOT HERE. The snapshot carries the scan's stored close and moves, named as such. The page reads the
// price now and today's change from the shared price stream for the rows on screen.
//
// CACHING: the history-derived fields (3-month, year-to-date, 1-year high, RSI, usual swing) are one heavier query over
// screen_days, kept in kv "screen-all-history" per scanned day, so it runs once a session. The whole snapshot is kept in
// memory for 10 minutes and in kv "screen-all" for 20 minutes, so a visitor is answered from a copy.
import type { Sql } from "./db.ts";
import { exchangeOfListing } from "./world-exchanges.ts";
import { FIELDS, PRESET_REGISTER_IDS, RSI_TAIL, wilderRsiOf, type FieldId, type PresetVerdict, type ScreenKind, type SnapRow, type Snapshot, type SourceStamp } from "./screen-all.ts";

export const HISTORY_KEY = "screen-all-history";
export const SNAPSHOT_KEY = "screen-all";
export const MEMORY_MS = 10 * 60_000;
export const KEPT_MS = 20 * 60_000;
/**
 * tabs27: a kept copy of the same session's scan older than KEPT_MS is shown at once, with its own build time, while one
 * rebuild runs after the answer; past this age the visitor waits for the build (about 3 s), as before.
 */
export const LATE_MS = 2 * 3600_000;
const LOCK = "screen-all";

type BoardItem = { id: string; symbol: string; name: string; kind: string; group?: string; yahoo?: string };
export type ScreenAllDeps = {
  /** Tests: catches the rebuild that runs after a late copy was answered (default: the host's waitUntil). */
  defer?: (p: Promise<unknown>) => void;
  now?: number;
  /** The board's markets (market.functions BOARD_MARKETS); tests pass their own. */
  board?: () => Promise<BoardItem[]>;
  /** Registered verdicts for the presets; default reads the register through the test ledger. */
  verdicts?: (ids: readonly string[]) => Promise<Record<string, PresetVerdict>>;
};

const asJson = <T,>(v: unknown): T => (typeof v === "string" ? (JSON.parse(v) as T) : (v as T));
const fin = (x: unknown): x is number => typeof x === "number" && Number.isFinite(x);
const n = (x: unknown): number | null => (x == null || !Number.isFinite(Number(x)) ? null : Number(x));
const norm = (s: string) => s.trim().toUpperCase().replace(/[./]/g, "-");

async function kvGet<T>(sql: Sql, key: string): Promise<{ value: T; at: string | null } | null> {
  const [r] = await sql<{ value: unknown; at: unknown }>`select value, at from kv where key = ${key}`;
  return r ? { value: asJson<T>(r.value), at: r.at == null ? null : new Date(String(r.at)).toISOString() } : null;
}
async function kvPut(sql: Sql, key: string, value: unknown): Promise<void> {
  await sql`insert into kv (key, value, at) values (${key}, ${JSON.stringify(value)}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`;
}

// ------------------------------------------------------------------ history-derived fields

/** Raise it to have the kept copy worked out again once. 2: copies built before the scan rows were repaired (pipeline10 b). */
// e2e1: 3, Wilder's RSI (the kept copy built under rule 2 holds the simple-average RSI and is rebuilt).
export const HISTORY_RULE = 3;
export type HistoryStore = { day: string | null; rule?: number; builtAt: string; rows: Record<string, Partial<Record<FieldId, number>>> };

/**
 * Every scanned stock's fields as of the newest scanned close: the scan's own row for the day (close, moves, flags)
 * and, over the last ~380 calendar days of stored daily closes on today's share basis, the 3-month change (64th newest close),
 * this year's change (last close of last year), distance below the 252-session high (240 closes needed), RSI over 14
 * changes (Wilder's, over the newest 100 closes; e2e1) and the usual daily swing (mean absolute move over 14 sessions).
 */
export async function computeHistory(sql: Sql, now = Date.now()): Promise<HistoryStore> {
  const [meta] = await sql<{ day: string | null }>`select max(day)::text as day from screen_days`;
  const day = meta?.day ? String(meta.day).slice(0, 10) : null;
  if (!day) return { day: null, rule: HISTORY_RULE, builtAt: new Date(now).toISOString(), rows: {} };
  const yearStart = `${day.slice(0, 4)}-01-01`;
  // pipeline7: the history fields (3 months, this year, 1-year high, RSI) come from the long store on today's share
  // basis (pipeline7/history-sql.ts); the scan's own row gives the close, the moves and the flags, as before.
  const { HISTORY_WITH } = await import("./pipeline7/history-sql.ts");
  const rows = await sql.query<Record<string, unknown>>(
    `with ${HISTORY_WITH},
    recent as (
      select symbol, day, close, row_number() over (partition by symbol order by day desc) as rn,
        close - lag(close) over (partition by symbol order by day) as diff
      from hist
    ),
    past as (
      select symbol,
        max(close) filter (where rn = 1) as h_close,
        max(close) filter (where rn = 64) as c63,
        (array_agg(close order by day desc) filter (where day < $3::date))[1] as c_ytd,
        max(close) filter (where rn <= 252) as hi252,
        count(*)::int as kept,
        count(diff) filter (where rn <= 14) as changes,
        array_agg(close order by day) filter (where rn <= ${RSI_TAIL}) as tail
      from recent group by symbol
    ),
    moves as (
      select symbol, avg(abs(ret1)) as swing from (
        select symbol, ret1, row_number() over (partition by symbol order by day desc) as rn from screen_days where day > $1::date - 40 and day <= $1::date
      ) m where rn <= 14 group by symbol
    )
    select s.symbol, s.close, s.ret1, s.ret5, s.ret20, s.z, s.surge, s.plunge, s.high63, s.low63,
      p.h_close, p.c63, p.c_ytd, p.hi252, p.kept, p.changes, p.tail, m.swing
    from screen_days s left join past p on p.symbol = s.symbol left join moves m on m.symbol = s.symbol
    where s.day = $1::date`,
    [day, 380, yearStart],
  );
  const out: HistoryStore["rows"] = {};
  for (const r of rows) {
    const close = n(r.close);
    if (close == null || close <= 0) continue;
    const f: Partial<Record<FieldId, number>> = { lastClose: close };
    const put = (k: FieldId, v: number | null) => {
      if (fin(v)) f[k] = v;
    };
    put("ret1", n(r.ret1));
    put("ret5", n(r.ret5));
    put("ret20", n(r.ret20));
    put("z", n(r.z));
    f.flagUp = r.surge ? 1 : 0;
    f.flagDown = r.plunge ? 1 : 0;
    f.flagHigh = r.high63 ? 1 : 0;
    f.flagLow = r.low63 ? 1 : 0;
    // The history's own newest close, so both ends of each change are on one share basis.
    const last = n(r.h_close) ?? close;
    const c63 = n(r.c63);
    if (c63 && c63 > 0) put("ret63", last / c63 - 1);
    const cy = n(r.c_ytd);
    if (cy && cy > 0) put("ytd", last / cy - 1);
    const hi = n(r.hi252);
    if (hi && hi > 0 && Number(r.kept) >= 240) put("off52", last / hi - 1);
    // e2e1: Wilder's RSI over the newest RSI_TAIL closes (screen-all.ts wilderRsiOf), the figure the preset's test scored.
    if (Number(r.changes) >= 14) put("rsi14", wilderRsiOf(Array.isArray(r.tail) ? (r.tail as unknown[]).map((c) => n(c)) : []));
    put("swing", n(r.swing));
    out[String(r.symbol)] = f;
  }
  return { day, rule: HISTORY_RULE, builtAt: new Date(now).toISOString(), rows: out };
}

/**
 * pipeline10 b: the copy is kept per scanned day, so a repair of that day's scan rows never reached this tab (VSH's
 * 20-session move on 2026-12-18 stayed +5.76% here after the scan row was measured again as +6.35%). A repair that
 * writes forgets the copy; the next build works it out again.
 */
export async function forgetHistory(sql: Sql): Promise<void> {
  await sql`delete from kv where key = ${HISTORY_KEY}`;
}

/** The kept history for the newest scanned day, or a fresh one (stored for the next visitor). */
export async function historyFields(sql: Sql, now = Date.now()): Promise<HistoryStore> {
  const [meta] = await sql<{ day: string | null }>`select max(day)::text as day from screen_days`;
  const newest = meta?.day ? String(meta.day).slice(0, 10) : null;
  const kept = await kvGet<HistoryStore>(sql, HISTORY_KEY).catch(() => null);
  if (kept?.value?.day && kept.value.day === newest && kept.value.rule === HISTORY_RULE) return kept.value;
  const fresh = await computeHistory(sql, now);
  if (fresh.day) await kvPut(sql, HISTORY_KEY, fresh).catch(() => undefined);
  return fresh;
}

// ------------------------------------------------------------------ the snapshot

const BOARD_KIND: Record<string, SnapRow["pk"]> = { equity: "equity", crypto: "crypto", fx: "fx", futures: "futures" };

/** Builds every row and every part. Never throws for a part; throws only when the stock lists themselves fail to load. */
export async function buildSnapshot(sql: Sql, deps: ScreenAllDeps = {}): Promise<Snapshot> {
  const t0 = Date.now();
  const now = deps.now ?? Date.now();
  const today = new Date(now).toISOString().slice(0, 10);
  const sources: SourceStamp[] = [];
  const stamp = (s: SourceStamp) => sources.push(s);
  const part = async <T,>(id: SourceStamp["id"], label: string, work: () => Promise<{ value: T; asOf: string | null; rows: number; note?: string | null }>): Promise<T | null> => {
    try {
      const got = await work();
      stamp({ id, label, asOf: got.asOf, rows: got.rows, note: got.note ?? null });
      return got.value;
    } catch (error) {
      stamp({ id, label, asOf: null, rows: 0, note: `not read: ${error instanceof Error ? error.message.slice(0, 120) : "unknown"}` });
      return null;
    }
  };

  // The stock lists: $1B+ (the nightly scan's list) and every US common stock worth $100M+ (the Under $10 page's list).
  const [{ universe }, { cheapUniverse }] = await Promise.all([import("./universe-data.ts"), import("./cheap-universe-data.ts")]);
  const rows = new Map<string, SnapRow>();
  for (const m of [...cheapUniverse.markets, ...universe.markets]) {
    rows.set(m.s, { s: m.s, n: m.n, k: "stock", pk: "equity", sec: m.sec || "", ind: m.ind || "", ex: "", co: "United States", f: m.cap > 0 ? { cap: m.cap } : {} });
  }
  stamp({ id: "list", label: `Stock lists: $1B+ built ${universe.builtAt.slice(0, 10)}, $100M+ built ${cheapUniverse.builtAt.slice(0, 10)}`, asOf: universe.builtAt, rows: rows.size, note: "Company value is from when the list was built, not live." });

  // Exchange, fund and ADR marks from the listing directory (the collector's daily read, or the built-in copy).
  const directory = await part("directory", "Listing directory (Nasdaq Trader)", async () => {
    const [{ readDirectory }, { pageSymbol, EXCHANGE_LABEL }] = await Promise.all([import("./symbol-master.server.ts"), import("./listed-directory.ts")]);
    const dir = await readDirectory(sql);
    const map = new Map<string, { ex: string; kind: string; etf: boolean }>();
    for (const t of dir.rows) map.set(pageSymbol(t[0]), { ex: EXCHANGE_LABEL[t[2]] ?? t[2], kind: t[3], etf: t[4] === 1 });
    return { value: map, asOf: dir.builtAt ?? null, rows: map.size, note: dir.source };
  });
  const mark = (row: SnapRow) => {
    const d = directory?.get(row.s);
    if (!d) return;
    row.ex = d.ex;
    if (d.etf || d.kind === "f") {
      row.k = "etf";
      row.co = "";
    } else if (d.kind === "a") {
      row.k = "world";
      row.co = "Outside the US (ADR)";
    }
  };
  for (const r of rows.values()) mark(r);

  // The board's own markets: funds, coins, currencies, futures, world indexes and yields, Toronto listings.
  await part("board", "The board's markets", async () => {
    const items = deps.board ? await deps.board() : (await import("@/lib/market.functions")).wideBoardItems();
    let added = 0;
    for (const it of items) {
      const pk = BOARD_KIND[it.kind] ?? "equity";
      const key = pk === "equity" ? it.symbol : `${pk}:${it.id}`;
      if (rows.has(key) || (pk === "equity" && rows.has(it.id))) continue;
      let k: ScreenKind = pk === "crypto" ? "coin" : pk === "fx" ? "fx" : pk === "futures" ? "future" : "stock";
      let co = pk === "equity" ? "United States" : "";
      const group = it.group ?? "";
      // A listing outside the US: Toronto, and the world exchanges added 2026-12-07 (world-exchanges.ts).
      const abroad = pk === "equity" ? exchangeOfListing(it.id ?? it.symbol) : null;
      if (abroad || (pk === "equity" && /toronto|canad|tsx/i.test(group))) {
        k = "world";
        co = abroad?.country ?? "Canada";
      }
      // The stream id: a coin's Coinbase product id (its id); anything else its Yahoo feed symbol when that differs.
      const st = pk !== "crypto" && it.yahoo && it.yahoo !== (it.id ?? it.symbol) ? it.yahoo : undefined;
      const row: SnapRow = { s: it.symbol, ...(it.id !== it.symbol ? { id: it.id } : {}), ...(st ? { st } : {}), n: it.name, k, pk, sec: group, ind: "", ex: k === "world" ? (abroad?.city ?? (co === "Canada" ? "Toronto" : "")) : "", co, f: {} };
      if (pk === "equity" && k === "stock") mark(row);
      rows.set(key, row);
      added++;
    }
    return { value: null, asOf: null, rows: added, note: "Coins, currencies, futures and funds have no company figures; their price columns come from the stream." };
  });

  // Stored scan history: close, moves, flags, 3-month, this year, 1-year high, RSI, usual swing.
  const hist = await part("scan", "Nightly scan (screen_days)", async () => {
    const h = await historyFields(sql, now);
    return { value: h, asOf: h.day, rows: Object.keys(h.rows).length, note: h.day ? `close of ${h.day}` : "no scan stored" };
  });
  for (const [s, f] of Object.entries(hist?.rows ?? {})) {
    const r = rows.get(s);
    if (r) Object.assign(r.f, f);
  }

  const stocks = [...rows.values()].filter((r) => r.pk === "equity" && (r.k === "stock" || r.k === "world")).map((r) => r.s);
  const bySym = (s: string) => rows.get(s) ?? rows.get(s.replace(/-/g, ".")) ?? null;
  const set = (s: string, k: FieldId, v: number | null | undefined) => {
    const r = bySym(s) ?? bySym(norm(s));
    if (r && fin(v)) r.f[k] = v;
  };

  // Heavy-volume list: volume against usual for the stocks on it.
  await part("scan", "Heavy-volume list", async () => {
    const got = await kvGet<{ day?: string; rows?: Array<{ symbol: string; volumeRatio?: number }> }>(sql, "spikes");
    const list = got?.value?.rows ?? [];
    if (got?.value?.day && hist?.day && got.value.day === hist.day) for (const x of list) set(x.symbol, "relVol", x.volumeRatio);
    return { value: null, asOf: got?.value?.day ?? null, rows: got?.value?.day === hist?.day ? list.length : 0, note: got?.value?.day && got.value.day !== hist?.day ? `list is for ${got.value.day}, not the scanned day; left out` : null };
  });

  // Short interest: FINRA's newest fully read settlement date.
  await part("short", "FINRA short interest", async () => {
    const [{ newestStoredRows }, { reading }] = await Promise.all([import("./short-interest.server.ts"), import("./short-interest.ts")]);
    const got = await newestStoredRows(sql, { prior: true });
    if (!got) return { value: null, asOf: null, rows: 0, note: "no settlement date fully read yet" };
    let k = 0;
    for (const [s, row] of Object.entries(got.rows)) {
      const r = reading(s, got.meta.date, row, got.prior?.rows[s] ?? null, got.prior?.date ?? null, null);
      if (!bySym(s) && !bySym(norm(s))) continue;
      k++;
      if (r.daysToCover != null && r.daysToCover < 999.99) set(s, "dtc", r.daysToCover);
      set(s, "shortChange", r.change);
    }
    return { value: null, asOf: got.meta.date, rows: k, note: `settled ${got.meta.date}` };
  });

  // Company figures (revenue growth, acceleration, runway): the figures the growth readers stored, and since
  // api.nasdaq.com stopped answering (2026-12-08) each company's own SEC filings where they are newer (sec-figures.ts).
  await part("company", "Company figures (SEC filings and the stored Nasdaq reads)", async () => {
    const [{ figuresFor }, { computeFacts }, { accelCheck }] = await Promise.all([import("./growth-any.server.ts"), import("./cheap-growth.ts"), import("./cheap-accel.ts")]);
    const figs = await figuresFor(sql, stocks);
    let k = 0;
    let newest: string | null = null;
    for (const [s, got] of figs) {
      const f = got.stored.figures;
      if (!f || f.problem) continue;
      const facts = computeFacts(f, today);
      if (!facts || facts.ageDays > 200) continue;
      k++;
      if (!newest || got.stored.readAt > newest) newest = got.stored.readAt;
      set(s, "revGrowth", facts.yoy);
      if (facts.runway != null) set(s, "runway", facts.runway);
      const a = accelCheck(f, today, null).accel;
      set(s, "accel", a.state === "speeding up" ? a.run : 0);
    }
    return { value: null, asOf: newest, rows: k, note: "figures over 200 days old are left out" };
  });

  // Options: IV rank from the options cards; puts per call and the unusual-call mark from the flow reader's newest read.
  await part("options", "Options readers (stored)", async () => {
    const cards = await sql<{ key: string; value: unknown }>`select key, value from kv where key like 'options-card:%'`;
    let k = 0;
    let newest: string | null = null;
    for (const c of cards) {
      const v = asJson<{ card?: { ivRank?: { rank?: number | null } }; day?: string }>(c.value);
      const rank = v?.card?.ivRank?.rank;
      if (fin(rank)) {
        set(c.key.slice("options-card:".length), "ivRank", rank);
        k++;
        if (v.day && (!newest || v.day > newest)) newest = v.day;
      }
    }
    // jobs1: the newer of Nasdaq's table (stopped answering on 2026-12-08) and the Alpaca table that replaced it. The
    // Alpaca table has no call-heavy-unusual flag, so "bigCalls" is left empty from it rather than read as "no".
    type FlowTable = { builtAt?: string; symbols?: Record<string, { day?: string; callVolume?: number; putVolume?: number; callHeavyUnusual?: boolean | null }> };
    const [nasdaq, alpaca] = await Promise.all([kvGet<FlowTable>(sql, "options-flow-today"), kvGet<FlowTable>(sql, "options-big-today")]);
    const flow = alpaca && (!nasdaq || (alpaca.at ?? "") > (nasdaq.at ?? "")) ? alpaca : nasdaq;
    // e2e3 (pipeline 9): the Alpaca table keeps each stock's newest read for up to three days; only the newest session's
    // reads give the column, so one "as of" never mixes Friday's put/call figures with Monday's.
    const flowDay = (await import("./e2e3/flow-day.ts")).newestFlowDay(flow?.value?.symbols);
    for (const [s, e] of Object.entries(flow?.value?.symbols ?? {})) {
      if (flowDay && e.day && e.day !== flowDay) continue;
      if (fin(e.callVolume) && e.callVolume > 0 && fin(e.putVolume)) set(s, "putCall", e.putVolume / e.callVolume);
      if (e.callHeavyUnusual != null) set(s, "bigCalls", e.callHeavyUnusual ? 1 : 0);
      k++;
    }
    return { value: null, asOf: flow?.value?.builtAt ?? newest, rows: k, note: "only stocks the options readers cover" };
  });

  // Events: next company event and the expected report move (catalyst index, stored).
  await part("events", "Company events (catalyst index)", async () => {
    const [{ loadCatalystIndex }, cat, { sizeOfRow, expectedSize }, { sessionsTo }] = await Promise.all([import("./catalysts.server.ts"), import("./catalysts.ts"), import("./catalyst-size.ts"), import("./daily-tabs.ts")]);
    const idx = await loadCatalystIndex(sql, now);
    let k = 0;
    for (const [s, lite] of Object.entries(idx.recs)) {
      if (!bySym(s)) continue;
      const next = cat.nextCatalyst(cat.catalystsFor({ from: idx.day, rec: cat.recordOfLite(s, lite), days: 60, includeMarket: false }));
      const inDays = next ? sessionsTo(idx.day, next.date) : null;
      if (inDays != null) {
        set(s, "earningsIn", inDays);
        k++;
      }
    }
    for (const [s, sr] of Object.entries(idx.sizes)) {
      const score = expectedSize(sizeOfRow(sr));
      if (fin(score)) set(s, "moveSize", Math.exp(score) - 1);
    }
    return { value: null, asOf: idx.at, rows: k, note: idx.sizeDay ? `expected moves built after ${idx.sizeDay}` : null };
  });

  // Analysts and insiders (Nasdaq snapshots of the last 7 days).
  await part("people", "Analysts and insiders (Nasdaq, stored)", async () => {
    const { loadAnalystInsiderFrom } = await import("./analyst-insider.server.ts");
    const b = await loadAnalystInsiderFrom(sql, new Date(now));
    for (const r of b.rows) {
      if (r.estimates) {
        set(r.symbol, "analystUp", r.estimates.raised);
        set(r.symbol, "analystDown", r.estimates.lowered);
      }
      if (r.insider) {
        set(r.symbol, "insiderBuys", r.insider.buys);
        set(r.symbol, "insiderSells", r.insider.sells);
      }
    }
    return { value: null, asOf: b.newestDay, rows: b.rows.length, note: "stocks read in the last 7 days" };
  });

  // House members' disclosed buys, last 90 days.
  await part("people", "House members' trades", async () => {
    const { congressBuysFrom } = await import("./congress-trades.server.ts");
    const got = await congressBuysFrom(sql, stocks, 90, now);
    let k = 0;
    for (const [s, b] of Object.entries(got)) {
      if (b) {
        set(s, "houseBuys", b.count);
        k++;
      }
    }
    return { value: null, asOf: today, rows: k, note: "disclosed buys in the last 90 days; stocks with none are left empty" };
  });

  // Headline lean (good minus bad) from the stored headline reads.
  await part("people", "Company headlines (stored reads)", async () => {
    const [{ readMedia }, { mediaFactor }] = await Promise.all([import("./sentiment.server.ts"), import("./sentiment.ts")]);
    const media = await readMedia(sql, stocks);
    let k = 0;
    let newest: string | null = null;
    for (const [s, rec] of media) {
      const m = mediaFactor(rec);
      if (m.tone === "–" || m.net == null) continue;
      set(s, "tone", m.net);
      k++;
      if (m.readAt && (!newest || m.readAt > newest)) newest = m.readAt;
    }
    return { value: null, asOf: newest, rows: k, note: "only stocks whose headlines were read, with enough headlines" };
  });

  const verdicts =
    (await part("list", "Test verdicts (register, via the test ledger)", async () => {
      const read = deps.verdicts ?? defaultVerdicts;
      const v = await read(PRESET_REGISTER_IDS);
      return { value: v, asOf: null, rows: Object.keys(v).length };
    })) ?? {};

  // The field list stays stable: a field nobody has is still offered, with its count of 0.
  void FIELDS;
  return { builtAt: new Date(now).toISOString(), day: hist?.day ?? null, rows: [...rows.values()], sources, verdicts, buildMs: Date.now() - t0, from: "built" };
}

async function defaultVerdicts(ids: readonly string[]): Promise<Record<string, PresetVerdict>> {
  const raw = (await import("../../research/register.json?raw")).default as string;
  const entries = (JSON.parse(raw) as { entries: Array<{ id: string }> }).entries;
  const { verdictFor } = await import("./test-ledger.ts");
  const out: Record<string, PresetVerdict> = {};
  for (const id of ids) {
    const v = await verdictFor(id, entries);
    out[id] = { verdict: v.verdict, said: v.said ?? null, passed: v.parts?.passed ?? null, name: v.name };
  }
  return out;
}

let memory: { at: number; snap: Snapshot } | null = null;
/** Tests: forget the in-memory copy. */
export const forgetSnapshot = () => {
  memory = null;
};

/** The snapshot a visitor gets: the in-memory copy, else the kept copy, else a fresh build (kept for the next one). */
export async function loadSnapshotFrom(sql: Sql, deps: ScreenAllDeps = {}): Promise<Snapshot> {
  const now = deps.now ?? Date.now();
  const t0 = Date.now();
  if (memory && now - memory.at < MEMORY_MS) return { ...memory.snap, from: "memory" };
  const kept = await kvGet<Snapshot>(sql, SNAPSHOT_KEY).catch(() => null);
  const [meta] = await sql<{ day: string | null }>`select max(day)::text as day from screen_days`.catch(() => [{ day: null }]);
  const newest = meta?.day ? String(meta.day).slice(0, 10) : null;
  if (kept?.value?.builtAt && now - Date.parse(kept.value.builtAt) < KEPT_MS && kept.value.day === newest && Array.isArray(kept.value.rows)) {
    memory = { at: now, snap: kept.value };
    return { ...kept.value, from: "kept", buildMs: Date.now() - t0 };
  }
  const build = async (): Promise<Snapshot> => {
    const snap = await buildSnapshot(sql, deps);
    memory = { at: now, snap };
    await kvPut(sql, SNAPSHOT_KEY, snap).catch(() => undefined);
    return snap;
  };
  const age = kept?.value?.builtAt ? now - Date.parse(kept.value.builtAt) : Infinity;
  if (kept && age >= 0 && age < LATE_MS && kept.value.day === newest && Array.isArray(kept.value.rows)) {
    const { takeAnswerLock, hostDefer } = await import("./stored-answer.server.ts");
    if (await takeAnswerLock(sql, LOCK, now)) (deps.defer ?? hostDefer)(build());
    return { ...kept.value, from: "kept", buildMs: Date.now() - t0 };
  }
  return build();
}

/**
 * "Screen history" for a saved screen: each member's newest stored close, and every scanned stock's average move over
 * the same span (from the saved day's close to the newest), from screen_days. Raw outcomes only.
 */
export async function savedOutcomeFrom(sql: Sql, symbols: readonly string[], fromDay: string | null): Promise<{ day: string | null; closes: Record<string, number>; all: { avg: number | null; n: number } }> {
  const want = [...new Set(symbols.map(String))].slice(0, 200);
  const [meta] = await sql<{ day: string | null }>`select max(day)::text as day from screen_days`;
  const day = meta?.day ? String(meta.day).slice(0, 10) : null;
  if (!day) return { day: null, closes: {}, all: { avg: null, n: 0 } };
  const closes: Record<string, number> = {};
  if (want.length) {
    const got = await sql<{ symbol: string; close: number }>`select symbol, close from screen_days where day = ${day}::date and symbol = any(${want}::text[])`;
    for (const r of got) if (fin(Number(r.close))) closes[String(r.symbol)] = Number(r.close);
  }
  let all = { avg: null as number | null, n: 0 };
  if (fromDay && /^\d{4}-\d{2}-\d{2}$/.test(fromDay) && fromDay < day) {
    const [a] = await sql<{ avg: number | null; n: number }>`
      select avg(b.close_adj / a.close_adj - 1) as avg, count(*)::int as n
      from screen_days_adj a join screen_days_adj b on b.symbol = a.symbol and b.day = ${day}::date
      where a.day = ${fromDay}::date and a.close > 0`;
    all = { avg: n(a?.avg), n: Number(a?.n ?? 0) };
  }
  return { day, closes, all };
}
