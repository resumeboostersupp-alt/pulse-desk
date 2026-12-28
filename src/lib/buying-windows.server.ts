// Buying windows: the collector step "buying windows", its forward record (register 2026-12-07-buying-windows-forward)
// and the page's one-row read. The rules are in buying-windows.ts; the evidence lines in buying-windows-evidence.ts.
//
// WHAT IS READ. The board's kv row "board-today" (the signals that passed, each with what it names), the ledger's
// verdicts (test-ledger.ts, read from the results files), and daily closes for the named instruments and SPY from
// Yahoo's spark feed (query1.finance.yahoo.com) through the Under $10 writer's own reader (cheap-forward.server.ts
// sparkSeries), 20 symbols a request. Closes are kept in kv "buying-windows-closes" and asked for again only for a
// symbol whose newest closed session is missing, so a normal day costs one batch after the close. A 403, 418, 429,
// 451 or a web page is a refusal: kv "buying-windows-refusal", no Yahoo read by this step for a day, and a refusal any
// other Yahoo reader of the site has on record within the day pauses it too. No other host or client is tried.
//
// STORED. kv "buying-windows" (the page's row: windows, evidence, context, tally). estimates kind "buying-window": one row
// per window opened (subject = symbol, slot = "<opened>|<signal>"), written when it opens and before any outcome, and
// graded once, after its scheduled end, with the return from the anchor close to the end close, SPY's return over
// the same sessions and the stock's own base rate. A window that closes early is still graded at its scheduled end.
// From tier rule v2 (2026-12-07, register 2026-12-07-buying-windows-tiers-forward) each row also carries tierRule "v2",
// its tier and baseUp (the share of horizon-long stretches that rose by more than the 0.5% cost), written at opening;
// the record panel and the closed-windows history are read from these rows.
import type { Sql } from "./db.ts";
import { keepVerdict } from "./algo12/kept.server.ts";
import {
  BASE_CLOSES,
  COST,
  FORWARD_ID,
  FORWARD_KIND,
  TIER_CHANGES,
  TIER_RULE,
  TIERS_ID,
  historyOf,
  recordOf,
  type HistoryRow,
  type Record2,
  type RecordRow,
  type Tier,
  WINDOW_SIGNALS,
  WINDOWS_LINE,
  baseRate,
  closeOnOrBefore,
  windowReturn,
  ranks,
  signalDef,
  stageInputs,
  stepWindows,
  FORWARD_BY,
  FORWARD_FROM,
  tallyOf,
  type Evidence,
  type GradedWindow,
  type Leg,
  type Naming,
  type Series,
  type StageEvidence,
  type Tally,
  type WindowKind,
} from "./buying-windows.ts";
import { contextLines, evidenceFor, REGISTER_OF, type ContextLine, type VerdictLite } from "./buying-windows-evidence.ts";
import { lastClosedSession, sessionsBetween } from "./nyse-calendar.ts";
import type { RegisterEntry } from "./test-ledger.ts";
import { CHEAP_RULE } from "./cheap-screen.ts";
import { armForwardOf, contextOf, growthOf, squeezeOf, triggerOf, type ArmForward, type WhyFacts } from "./buying-windows-why.ts";

export const WINDOWS_KEY = "buying-windows";
export const CLOSES_KEY = "buying-windows-closes";
export const REFUSAL_KEY = "buying-windows-refusal";
const BOARD_KEY = "board-today";
const HOST = "query1.finance.yahoo.com";
const DAY_MS = 86_400_000;
/** Closes kept per symbol: enough for a 60-session base rate and the mini chart. The base rate covers these, not a year. */
const KEEP_CLOSES = BASE_CLOSES;
/** A window whose instrument has no close this many sessions after its end is graded as missing. */
const MISSING_AFTER = 10;
const BENCH = "SPY";
/** Every Yahoo reader's refusal record (backdrop.server.ts keeps the same list); one within the day pauses this step. */
const YAHOO_REFUSAL_KEYS = [REFUSAL_KEY, "factor-tilt-refusal", "cheap-refusal", "explosive-board-yahoo-refusal", "explosive-forward-refusal", "breakout-forward-refusal", "exploder-forward-refusal", "picks-refusal", "model-portfolio-refusal", "price-target-refusal"];

export type WindowsStore = {
  at: string;
  /** The newest closed session the windows were worked out for. */
  day: string;
  /** The board row's own time, so the step re-works only when the board changed. */
  boardAt: string | null;
  line: string;
  legs: Leg[];
  evidence: Record<string, Evidence>;
  /** Signals on the board whose evidence ranks, and those that do not (with why). */
  signals: Array<{ id: string; name: string; on: boolean; why: string | null; named: number }>;
  context: ContextLine[];
  tally: Tally;
  forwardId: string;
  notes: string[];
  /** Tier rule v2 (absent on rows stored before it): the record per tier and kind, closed windows, and what changed. */
  tierRule?: string;
  tiersId?: string;
  cost?: number;
  record?: Record2;
  history?: HistoryRow[];
  changes?: readonly string[];
};

type BoardFiring = { symbol: string; name: string | null; kind: string; detail: string };
type BoardRow = { at: string; signals: Array<{ id: string; name: string; asOf: string | null; firings: BoardFiring[] }>; dropped?: Array<{ id: string; why: string }> };

export type SparkReader = (symbols: string[]) => Promise<Map<string, Series>>;

export type WindowsDeps = {
  register?: () => Promise<RegisterEntry[]>;
  verdict?: (id: string, entries: RegisterEntry[]) => Promise<VerdictLite>;
  /** Daily closes (1 year) for up to 20 symbols a call; throws an error with a numeric `status` on a refusal. */
  spark?: SparkReader;
  /** Sector and whether a symbol is a common stock (default: cheap-universe-data.ts). */
  sectors?: () => Promise<Map<string, string>>;
  /**
   * SEAM: instruments in a lifecycle stage with that stage's history verdict (the explosive program's six-stage
   * lifecycle). Only Accumulation and Pre-breakout, and only when their test passed, can open a window. Nothing on the
   * site supplies this yet, so the default is an empty list.
   */
  stages?: (sql: Sql) => Promise<StageEvidence[]>;
};

const asJson = <T,>(v: unknown): T => (typeof v === "string" ? (JSON.parse(v) as T) : (v as T));

async function kvGet<T>(sql: Sql, key: string): Promise<T | null> {
  const [row] = await sql<{ value: unknown }>`select value from kv where key = ${key}`;
  return row ? asJson<T>(row.value) : null;
}
async function kvSet(sql: Sql, key: string, value: unknown): Promise<void> {
  await sql`insert into kv (key, value, at) values (${key}, ${JSON.stringify(value)}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`;
}

const defaultDeps: Required<WindowsDeps> = {
  register: async () => {
    const raw = (await import("../../research/register.json?raw")).default as string;
    return ((JSON.parse(raw) as { entries?: RegisterEntry[] }).entries ?? []).filter((e) => typeof e?.id === "string");
  },
  verdict: async (id, entries) => (await import("./test-ledger.ts")).verdictFor(id, entries),
  spark: async (symbols) => (await import("./cheap-forward.server.ts")).sparkSeries(symbols, "1y"),
  sectors: async () => new Map((await import("./cheap-universe-data.ts")).cheapUniverse.markets.map((m) => [m.s.toUpperCase(), m.sec || "Other"])),
  stages: async () => [],
};

async function yahooRefusal(sql: Sql, now: number): Promise<string | null> {
  const rows = await sql<{ key: string; value: unknown }>`select key, value from kv where key = any(${YAHOO_REFUSAL_KEYS}::text[])`.catch(() => [] as Array<{ key: string; value: unknown }>);
  for (const r of rows) {
    const v = asJson<{ at?: unknown }>(r.value);
    const at = typeof v?.at === "string" ? Date.parse(v.at) : typeof v?.at === "number" ? v.at : NaN;
    if (Number.isFinite(at) && now >= at && now - at < DAY_MS) return r.key;
  }
  return null;
}

/** The rule-sweep firing's rule ids, from the board's detail ("rule B12" or "rules B12, B14"). */
export function ruleIdsOf(detail: string): string[] {
  const m = /^rules?\s+([A-Z]\d+(?:,\s*[A-Z]\d+)*)/.exec(detail.trim());
  return m ? m[1].split(/,\s*/) : [];
}

/** What the board names now, as window namings (only window signals; rule-sweep split per rule). */
export function namingsOf(board: BoardRow, sectors: ReadonlyMap<string, string>): Naming[] {
  const out: Naming[] = [];
  for (const s of board.signals) {
    for (const f of s.firings) {
      const symbol = f.symbol.toUpperCase();
      const kind: WindowKind = f.kind === "future" ? "future" : f.kind === "coin" ? "coin" : f.kind === "stock" ? (sectors.has(symbol) ? "stock" : "fund") : "stock";
      if (f.kind === "contract") continue;
      const sector = kind === "stock" ? (sectors.get(symbol) ?? "Other") : kind === "fund" ? "Funds" : kind === "future" ? "Futures" : "Coins";
      const ids = s.id === "rule-sweep-buy" ? ruleIdsOf(f.detail).map((r) => `rule-sweep-buy:${r}`) : [s.id];
      for (const signalId of ids) if (signalDef(signalId)) out.push({ signalId, symbol, name: f.name, kind, sector, asOf: s.asOf });
    }
  }
  return out;
}

/** The step's view of which evidence may gate: ranks on the ledger AND its board signal is on the board now. */
export function gateEvidence(evidence: Record<string, Evidence>, board: BoardRow): { gate: Record<string, Evidence>; signals: WindowsStore["signals"] } {
  const onBoard = new Set(board.signals.map((s) => s.id));
  const gate: Record<string, Evidence> = {};
  const signals: WindowsStore["signals"] = [];
  for (const def of WINDOW_SIGNALS) {
    const e = evidence[def.id];
    const passes = ranks(e);
    // A lifecycle stage is not a board signal: its own verdict is the whole gate.
    const on = passes && (def.boardId == null || onBoard.has(def.boardId));
    if (on) gate[def.id] = e;
    const dropped = def.boardId == null ? null : (board.dropped?.find((d) => d.id === def.boardId)?.why ?? null);
    signals.push({
      id: def.id,
      name: def.name,
      on,
      why: on ? null : !e ? (def.boardId == null ? "No stage evidence is supplied yet (the lifecycle stages are not built)." : "Its results file could not be read.") : e.afterCost === "failed" ? `Its test passed before costs but not after a 0.5% trading cost, so it never opens or ranks a window (tier rule v2, ${TIERS_ID}).` : !passes ? `Its test's verdict on the ledger is "${e.verdict}"${e.partPassed ? "" : " for this part"}, so it never opens or ranks a window.` : (dropped ?? "It is not on today's board."),
      named: board.signals.find((s) => s.id === def.boardId)?.firings.length ?? 0,
    });
  }
  return { gate, signals };
}

type ClosesStore = { day: string; series: Record<string, { days: string[]; closes: number[] }> };

/** Daily closes up to `day` for each symbol, from the kept copy or one read for the ones missing `day`. */
async function closesFor(sql: Sql, symbols: string[], day: string, spark: SparkReader, now: number, until: number, notes: string[]): Promise<Map<string, Series>> {
  const kept = (await kvGet<ClosesStore>(sql, CLOSES_KEY)) ?? { day, series: {} };
  const out = new Map<string, Series>();
  const want: string[] = [];
  for (const s of symbols) {
    const k = kept.series[s];
    if (k && k.days.length && k.days[k.days.length - 1] >= day) out.set(s, k);
    else want.push(s);
  }
  if (want.length) {
    const paused = await yahooRefusal(sql, now);
    if (paused) notes.push(`closes not read: a Yahoo refusal is on record within the day (${paused}); ${want.length} symbols use the kept copy`);
    else {
      for (let i = 0; i < want.length && Date.now() < until; i += 20) {
        const chunk = want.slice(i, i + 20);
        try {
          const got = await spark(chunk);
          for (const [sym, s] of got) {
            const keep = s.days.map((d, j) => [d, s.closes[j]] as const).filter(([d, c]) => d <= day && c > 0);
            if (keep.length) kept.series[sym.toUpperCase()] = { days: keep.map((x) => x[0]).slice(-KEEP_CLOSES), closes: keep.map((x) => x[1]).slice(-KEEP_CLOSES) };
          }
        } catch (error) {
          const status = (error as { status?: unknown })?.status;
          if (typeof status === "number") {
            await kvSet(sql, REFUSAL_KEY, { host: HOST, status, at: new Date(now).toISOString() });
            notes.push(`${HOST} refused (${status}); not asked again by this step for a day`);
            break;
          }
          notes.push(`a batch of closes could not be read`);
        }
      }
      if (want.some((s) => !kept.series[s])) notes.push(`${want.filter((s) => !kept.series[s]).length} symbols have no daily closes`);
    }
    for (const s of want) if (kept.series[s]) out.set(s, kept.series[s]);
    // Keep only what is still asked for, so the row does not grow without end.
    const keepSet = new Set(symbols);
    kept.series = Object.fromEntries(Object.entries(kept.series).filter(([s]) => keepSet.has(s)));
    kept.day = day;
    await kvSet(sql, CLOSES_KEY, kept);
  }
  return out;
}

type OpenRow = { id: number; subject: string; slot: string; quoted: number | null; detail: unknown };
type RowDetail = { signalId: string; opened: string; endsOn: string; spyAnchor: number | null; baseR: number | null };

/** Grades every recorded window whose scheduled end has a close. Returns how many were graded. */
async function gradeDue(sql: Sql, rows: OpenRow[], series: ReadonlyMap<string, Series>, day: string): Promise<number> {
  let n = 0;
  const spy = series.get(BENCH);
  for (const row of rows) {
    const d = asJson<RowDetail>(row.detail);
    if (!d?.endsOn || d.endsOn > day) continue;
    const s = series.get(row.subject);
    const end = closeOnOrBefore(s, d.endsOn);
    const reached = s && s.days.length && s.days[s.days.length - 1] >= d.endsOn;
    if (!end || !reached || end.day < d.opened) {
      if (sessionsBetween(d.endsOn, day) > MISSING_AFTER) {
        await sql`update estimates set graded_at = now(), hit = null, outcome = ${JSON.stringify({ missing: true, why: "no close at or after the window's end" })}::jsonb where id = ${row.id}`;
        n++;
      }
      continue;
    }
    if (!(row.quoted != null && row.quoted > 0)) continue;
    // dataaudit10 F4: both legs from the series the end close comes from (a split inside the window re-bases it).
    const w = windowReturn(s, d.opened, d.endsOn, row.quoted);
    if (!w) continue;
    const r = w.r;
    const spyW = d.spyAnchor ? windowReturn(spy, d.opened, d.endsOn, d.spyAnchor) : null;
    const spyR = spyW ? spyW.r : null;
    const outcome = { r, spyR, baseR: d.baseR, endDay: w.endDay, endClose: w.endClose, anchor: w.anchor };
    await sql`update estimates set graded_at = now(), hit = ${spyR == null ? null : r > spyR}, outcome = ${JSON.stringify(outcome)}::jsonb where id = ${row.id}`;
    n++;
  }
  return n;
}

const KINDS: readonly WindowKind[] = ["stock", "fund", "future", "coin"];

/** The forward rows as the record reads them. A v1 row's tier is its signal's v1 tier (heavy call buying was tier 1). */
export function recordRowsOf(rows: ReadonlyArray<{ subject: string; slot: string; quoted: number | null; detail: unknown; outcome: unknown; graded: boolean }>): RecordRow[] {
  const out: RecordRow[] = [];
  for (const r of rows) {
    const d = asJson<Partial<RowDetail> & { tier?: unknown; tierRule?: unknown; kind?: unknown; baseUp?: unknown }>(r.detail) ?? {};
    const o = r.graded ? asJson<{ r?: number; spyR?: number | null; missing?: boolean; endClose?: number }>(r.outcome) : null;
    const [opened, signalId] = [r.slot.split("|")[0], r.slot.split("|").slice(1).join("|")];
    const tier: Tier = d.tier === 1 || d.tier === 2 ? d.tier : signalId === "options-calls-top-fifth" ? 1 : (signalDef(signalId)?.tier ?? 2);
    out.push({
      symbol: r.subject,
      signalId,
      opened,
      endsOn: typeof d.endsOn === "string" ? d.endsOn : opened,
      tier,
      rule: d.tierRule === TIER_RULE ? TIER_RULE : null,
      kind: KINDS.includes(d.kind as WindowKind) ? (d.kind as WindowKind) : "stock",
      anchor: typeof r.quoted === "number" ? r.quoted : null,
      r: typeof o?.r === "number" ? o.r : null,
      spyR: typeof o?.spyR === "number" ? o.spyR : null,
      baseR: typeof d.baseR === "number" ? d.baseR : null,
      baseUp: typeof d.baseUp === "number" ? d.baseUp : null,
      graded: r.graded,
      missing: o?.missing === true,
      endClose: typeof o?.endClose === "number" ? o.endClose : null,
    });
  }
  return out;
}

async function tallyNow(sql: Sql, today: string): Promise<{ tally: Tally; rows: RecordRow[] }> {
  const rows = await sql<{ subject: string; slot: string; quoted: number | null; detail: unknown; outcome: unknown; graded: boolean }>`select subject, slot, quoted, detail, outcome, graded_at is not null as graded from estimates where kind = ${FORWARD_KIND}`;
  const graded: GradedWindow[] = [];
  for (const r of rows) {
    // algo12: the entry's record starts with the 2026-12-07 session; windows opened on 12-04 are not its own.
    if (!r.graded || r.slot.slice(0, 10) < FORWARD_FROM) continue;
    const o = asJson<{ r?: number; spyR?: number | null; baseR?: number | null; missing?: boolean }>(r.outcome);
    if (!o || o.missing || typeof o.r !== "number") continue;
    graded.push({ opened: r.slot.split("|")[0], r: o.r, spyR: o.spyR ?? null, baseR: o.baseR ?? null });
  }
  return { tally: await keepVerdict(sql, FORWARD_ID, tallyOf(rows.length, graded, today), (x) => x.judged === true), rows: recordRowsOf(rows) };
}

/**
 * Collector step "buying windows": re-works the windows when the board changes or a new session has closed, writes
 * every newly opened window to the forward record before any outcome, and grades the ones whose end has passed.
 */
export async function collectBuyingWindows(sql: Sql, opts: { now?: number; budgetMs?: number; force?: boolean; deps?: WindowsDeps } = {}): Promise<string> {
  const now = opts.now ?? Date.now();
  const until = Date.now() + Math.max(0, opts.budgetMs ?? 15_000);
  const deps = { ...defaultDeps, ...(opts.deps ?? {}) };
  const board = await kvGet<BoardRow>(sql, BOARD_KEY);
  if (!board?.signals) return "buying windows wait for the board";
  const day = lastClosedSession(now);
  const prev = await kvGet<WindowsStore>(sql, WINDOWS_KEY);
  const open = await sql<OpenRow>`select id, subject, slot, quoted, detail from estimates where kind = ${FORWARD_KIND} and graded_at is null`;
  const due = open.filter((r) => (asJson<RowDetail>(r.detail)?.endsOn ?? "9999") <= day);
  // A row stored under an earlier tier rule is re-worked at once, so a changed rule never waits for the next close.
  if (!opts.force && prev && prev.day === day && prev.boardAt === board.at && !due.length && prev.tierRule === TIER_RULE) return "buying windows up to date";
  if (until - Date.now() < 2000) return "buying windows skipped: out of time";

  const notes: string[] = [];
  const entries = await deps.register();
  const ids = [...new Set([...Object.values(REGISTER_OF), "2026-12-07-unusual-clusters-forward", "2026-12-07-congress-trades-history", "2026-12-07-news-press-events-forward", "2026-12-07-drivers-readings-history", "2026-12-02-earnings-beat", "2026-12-07-catalyst-range-coverage", "2026-12-07-squeeze-setup-history", "2026-12-02-picks-engine", "2026-12-06-explosive-h1-days-to-cover", "2026-12-07-squeeze-v2-history", "2026-12-07-catalyst-size-history", "2026-12-02-entry-after-earnings-gap"])];
  const verdicts: Record<string, VerdictLite> = {};
  for (const id of ids) verdicts[id] = await deps.verdict(id, entries);
  const stage = stageInputs(await deps.stages(sql).catch(() => [] as StageEvidence[]));
  const evidence = { ...evidenceFor(verdicts), ...stage.evidence };
  const { gate, signals } = gateEvidence(evidence, board);
  const named = [...namingsOf(board, await deps.sectors()), ...stage.named];

  const symbols = [...new Set([BENCH, ...named.filter((n) => gate[n.signalId]).map((n) => n.symbol), ...(prev?.legs ?? []).filter((l) => !l.closedOn).map((l) => l.symbol), ...due.map((r) => r.subject)])];
  const series = await closesFor(sql, symbols, day, deps.spark, now, until, notes);

  const result = stepWindows(prev?.legs ?? [], { day, named: named.filter((n) => gate[n.signalId]), evidence: gate, series });

  // The forward record: every window opened, written now, before its outcome exists.
  const spy = series.get(BENCH);
  const rows = result.opened.map((l) => {
    const s = series.get(l.symbol)!;
    const at = closeOnOrBefore(s, l.opened)!;
    const def = signalDef(l.signalId)!;
    const h = def.horizonSessions ?? 21;
    const detail: RowDetail & Record<string, unknown> = {
      signalId: l.signalId,
      opened: l.opened,
      endsOn: l.endsOn,
      spyAnchor: closeOnOrBefore(spy, l.opened)?.close ?? null,
      baseR: l.baseR ?? baseRate(s.closes.slice(0, at.i + 1), h),
      zone: l.zone,
      kind: l.kind,
      registerId: FORWARD_ID,
      // Tier rule v2 (TIERS_ID): written at opening, before any outcome.
      tierRule: TIER_RULE,
      tier: gate[l.signalId]?.tier ?? def.tier,
      baseUp: l.baseUp ?? null,
      cost: COST,
      alsoRegisterId: TIERS_ID,
    };
    return { subject: l.symbol, slot: `${l.opened}|${l.signalId}`, due: `${l.endsOn}T21:30:00Z`, quoted: l.zone.anchor, detail };
  });
  if (rows.length) {
    await sql`insert into estimates (kind, subject, slot, due_at, quoted, detail) select ${FORWARD_KIND}, x.subject, x.slot, x.due::timestamptz, x.quoted, x.detail from jsonb_to_recordset(${JSON.stringify(rows)}::jsonb) as x(subject text, slot text, due text, quoted float8, detail jsonb) on conflict (kind, subject, slot) do nothing`;
  }
  const graded = await gradeDue(sql, due, series, day);
  const { tally, rows: recordRows } = await tallyNow(sql, new Date(now).toISOString().slice(0, 10));

  // algo12: each tier is judged once, at its count or on the entry's last day; its first verdict stands.
  const record = recordOf(recordRows), last = new Date(now).toISOString().slice(0, 10) >= FORWARD_BY;
  for (const [i, c] of record.tiers.entries()) record.tiers[i] = await keepVerdict(sql, `${TIERS_ID}#${i + 1}`, c, (x) => last || x.status === "passed" || x.status === "no edge");

  const store: WindowsStore = {
    at: new Date(now).toISOString(),
    day,
    boardAt: board.at ?? null,
    line: WINDOWS_LINE,
    legs: result.legs,
    evidence,
    signals,
    context: contextLines(verdicts),
    tally,
    forwardId: FORWARD_ID,
    tierRule: TIER_RULE,
    tiersId: TIERS_ID,
    cost: COST,
    record,
    history: historyOf(recordRows, result.legs),
    changes: TIER_CHANGES,
    notes: [...notes, ...(result.skipped.length ? [`${result.skipped.length} named but not opened (${[...new Set(result.skipped.map((s) => s.why))].join("; ")})`] : [])],
  };
  await kvSet(sql, WINDOWS_KEY, store);
  const openCount = result.legs.filter((l) => !l.closedOn).length;
  return `buying windows: ${openCount} open, ${result.opened.length} opened, ${result.closed.length} closed, ${graded} graded${notes.some((n) => /refus|refused/.test(n)) ? "; closes paused (Yahoo refusal)" : ""}`;
}

/** The page's read: one row. */
export async function loadBuyingWindows(sql: Sql): Promise<WindowsStore | null> {
  return kvGet<WindowsStore>(sql, WINDOWS_KEY);
}

export type WindowFacts = { facts: Record<string, WhyFacts>; armForward: Record<string, ArmForward>; notes: string[] };

/**
 * The stored figures the cards' "Why it's here" lines read, for the open windows' stocks only: the Under $10 flag row
 * of the day each window opened (and that day's group size), the newest growth row's facts and headline lean, the
 * Under $10 context view's row, the Short squeeze watch row, and the Under $10 arms' kept forward tally. Read-only,
 * every read cut down to these symbols in the database; a part that fails is left out and its lines say "not read".
 */
export async function loadWindowFacts(sql: Sql, store: Pick<WindowsStore, "legs">): Promise<WindowFacts> {
  const open = store.legs.filter((l) => !l.closedOn && l.kind === "stock");
  const syms = [...new Set(open.map((l) => l.symbol))];
  const facts: Record<string, WhyFacts> = Object.fromEntries(syms.map((s) => [s, {} as WhyFacts]));
  const armForward: Record<string, ArmForward> = {};
  const notes: string[] = [];
  if (!syms.length) return { facts, armForward, notes };
  const symJson = JSON.stringify(syms);
  const cheapLegs = open.filter((l) => l.signalId === "cheap-arm-a" || l.signalId === "cheap-arm-b");
  const days = [...new Set(cheapLegs.map((l) => l.opened))];
  const part = async <T,>(what: string, run: () => Promise<T>): Promise<T | null> => {
    try {
      return await run();
    } catch {
      notes.push(`${what} not read`);
      return null;
    }
  };
  const [flags, groups, growth, ctx, sq, tally] = await Promise.all([
    days.length ? part("Under $10 flags", () => sql<{ kind: string; subject: string; slot: string; detail: unknown }>`select kind, subject, slot, detail from estimates where kind in ('cheap-a', 'cheap-b') and subject = any(${syms}::text[]) and slot = any(${days}::text[])`) : Promise.resolve([]),
    days.length ? part("Under $10 group sizes", () => sql<{ slot: string; members: number | null; raw: unknown; counted: unknown }>`select slot, jsonb_array_length(detail->'members') as members, detail->'raw' as raw, detail->'counted' as counted from estimates where kind = 'cheap-base' and subject = 'group' and slot = any(${days}::text[])`) : Promise.resolve([]),
    part("growth rows", () => sql<{ slot: string; facts: unknown; news: unknown }>`
      select slot,
        (select jsonb_object_agg(k, e.detail->'facts'->k) from jsonb_array_elements_text(${symJson}::jsonb) k where e.detail->'facts' ? k) as facts,
        (select jsonb_object_agg(k, e.detail->'news'->k) from jsonb_array_elements_text(${symJson}::jsonb) k where e.detail->'news' ? k) as news
      from estimates e where e.kind = 'cheap-growth-base' order by e.slot desc limit 1`),
    part("Under $10 context", () => sql<{ rows: unknown }>`select (select jsonb_object_agg(k, kv.value->'view'->'rows'->k) from jsonb_array_elements_text(${symJson}::jsonb) k where kv.value->'view'->'rows' ? k) as rows from kv where kv.key = 'cheap-context-view'`),
    part("short squeeze watch", () => sql<{ day: string | null; rows: unknown }>`select kv.value->>'day' as day, (select jsonb_agg(r) from jsonb_array_elements(kv.value->'rows') r where r->>'s' = any(${syms}::text[])) as rows from kv where kv.key = 'squeeze-watch'`),
    part("Under $10 forward tally", () => sql<{ arms: unknown }>`select value->'arms' as arms from kv where key = 'cheap-tally'`),
  ]);
  const group = new Map((groups ?? []).map((g) => [g.slot, g]));
  for (const l of cheapLegs) {
    const arm = l.signalId === "cheap-arm-a" ? "A" : "B";
    const kind = arm === "A" ? "cheap-a" : "cheap-b";
    const row = (flags ?? []).find((f) => f.kind === kind && f.subject === l.symbol && f.slot === l.opened);
    const g = group.get(l.opened);
    const raw = g ? asJson<Record<string, unknown> | null>(g.raw) : null;
    const counted = g ? asJson<Record<string, unknown> | null>(g.counted) : null;
    const picked = typeof raw?.[arm] === "number" ? (raw[arm] as number) : null;
    // The list is cut to the arm's first 20 new names (rankArm's limit), so "listed" is the smaller of the two.
    const listed = Array.isArray(counted?.[arm]) ? Math.min((counted[arm] as unknown[]).length, CHEAP_RULE.perArm) : null;
    const t = row ? triggerOf(l.opened, asJson(row.detail), g?.members == null ? null : Number(g.members), { picked, listed }) : null;
    if (t) facts[l.symbol].triggers = { ...(facts[l.symbol].triggers ?? {}), [l.signalId]: t };
  }
  const g = growth?.[0];
  const gf = g ? asJson<Record<string, unknown> | null>(g.facts) ?? {} : {};
  const gn = g ? asJson<Record<string, unknown> | null>(g.news) ?? {} : {};
  const cr = ctx?.[0] ? asJson<Record<string, unknown> | null>(ctx[0].rows) ?? {} : {};
  const sr = sq?.[0] ? asJson<Array<Record<string, unknown>> | null>(sq[0].rows) ?? [] : [];
  for (const s of syms) {
    if (g) facts[s].growth = growthOf(g.slot, gf[s], gn[s]);
    if (ctx?.[0]) facts[s].context = contextOf(cr[s]);
    if (sq?.[0]) facts[s].squeeze = squeezeOf(sr.find((r) => r.s === s), sq[0]?.day ?? null);
  }
  const arms = tally?.[0] ? asJson<Record<string, unknown> | null>(tally[0].arms) : null;
  for (const [id, arm] of [["cheap-arm-a", "A"], ["cheap-arm-b", "B"]] as const) {
    const a = armForwardOf(arms?.[arm]);
    if (a) armForward[id] = a;
  }
  return { facts, armForward, notes };
}
