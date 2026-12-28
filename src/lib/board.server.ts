// Today's board, today's alert events and the forward-test scoreboard, worked out by one collector step ("board")
// from what the site already stores, and kept in two kv rows so a page view is one read:
//   kv "board-today"   the signals that passed a registered test, each with today's list and its forward record,
//                      the signals dropped after passing, and one scoreboard row per registered forward test;
//   kv "alerts-today"  today's alert events (a board signal named a symbol, a day move of 10% or more, an
//                      options-and-media flip), read by the browser's five-minute check for watched symbols only.
// NO NEW HOST: nothing here asks anyone outside the site's own database. The optional e-mail digest lives in
// alerts-notify.server.ts and is off unless the owner sets its keys.
//
// Which signal qualifies is board.ts's job (from the ledger's verdicts); this file only reads the lists and records.
import { edgeForSignal, isPick, type EdgeLedger } from "./edge-ledger.ts";
import type { Sql } from "./db.ts";
import { closeText } from "./display-text.ts";
import {
  BOARD_LINE,
  SIGNALS,
  boardEvents,
  emptyForward,
  forwardWord,
  mergeEvents,
  moveEvents,
  qualify,
  scoreRows,
  sentimentEvents,
  topFifth,
  type AlertEvent,
  type BoardFiring,
  type DayMove,
  type ForwardRecord,
  type ForwardWord,
  type ScoreRow,
  type SentimentLists,
  type SignalDef,
  type VerdictRead,
} from "./board.ts";
import type { RegisterEntry } from "./test-ledger.ts";
import { signedFixed } from "./signed-text.ts";
import { earningsWindow } from "./sig3/asof.ts";
import { sureHalves } from "./buys13/sure.ts";

export const BOARD_KEY = "board-today";
export const ALERTS_KEY = "alerts-today";
/** The step works the board out again at most this often. */
export const FRESH_MS = 20 * 60_000;
/** The most of one signal's list kept for the page (its full count is kept beside it). */
export const KEEP_PER_SIGNAL = 40;
/** The most alert events kept for the day. */
export const KEEP_EVENTS = 2000;

/**
 * Keys other modules own, written out rather than imported (those modules pull in their collectors). The PGLite
 * test checks each against its owner's exported constant.
 */
export const STORE_KEYS = {
  radar: "breakout-radar",
  /** The radar's reading stage (day, markets read so far, a refusal note), for the empty lists' line. */
  radarStage: "breakout-forward-stage",
  breakoutTally: "breakout-forward-tally",
  cheapTally: "cheap-tally",
  optionsTally: "options-tally",
  exploderTally: "exploder-forward-tally",
  strategy: "strategy-status",
  spikes: "spikes",
  sentimentToday: "sentiment-today",
  sentimentTally: "sentiment-forward-tally",
} as const;

export type Firing = {
  symbol: string;
  name: string | null;
  kind: "stock" | "future" | "coin" | "contract";
  /** One short line of figures for the row. */
  detail: string;
  /** Stocks, futures and coins can be starred; exchange contracts are not on the watchlist. */
  watchable: boolean;
  url?: string | null;
};

export type BoardSignal = {
  id: string;
  name: string;
  lists: string;
  registerId: string;
  /** The ledger's verdict word, and one line on what passed, read from the results file. */
  verdictWord: string;
  passedLine: string;
  firings: Firing[];
  /** How many the list named in full (the page keeps at most KEEP_PER_SIGNAL). Null when it could not be read. */
  total: number | null;
  /** The session, month or moment the list is from. */
  asOf: string | null;
  /** Why the list is empty or missing, in plain words. */
  emptyNote: string | null;
  caveat: string | null;
  forward: ForwardRecord;
  forwardNote: string;
  forwardDecides: boolean;
};

export type BoardStore = {
  at: string;
  day: string;
  line: string;
  signals: BoardSignal[];
  dropped: Array<{ id: string; name: string; registerId: string; why: string }>;
  scoreboard: ScoreRow[];
  notes: string[];
};

export type AlertStore = {
  at: string;
  day: string;
  events: AlertEvent[];
  counts: { board: number; move: number; sentiment: number };
  /** The stored options-and-media lists, kept so tomorrow's run can find flips. */
  sentiment: SentimentLists | null;
  sentimentBefore: SentimentLists | null;
  sentimentNote: string;
};

export type BoardDeps = {
  /** The register's entries (default: research/register.json, inlined at build time). */
  register?: () => Promise<RegisterEntry[]>;
  /** A register id's verdict (default: the ledger's verdictFor). */
  verdict?: (id: string, entries: RegisterEntry[]) => Promise<VerdictRead & { name?: string | null }>;
  /** The listed US stocks worth $100 million or more, with names (default: cheap-universe-data.ts). */
  listed?: () => Promise<Array<{ s: string; n: string }>>;
  /** The edge ledger's rows (default: src/lib/edge-ledger-results.ts); only its picks raise "on today's board" alerts. */
  edge?: () => Promise<Pick<EdgeLedger, "rows">>;
};

const asJson = <T,>(v: unknown): T => (typeof v === "string" ? (JSON.parse(v) as T) : (v as T));
const pct = (x: number | null | undefined, d = 1) => (typeof x === "number" && Number.isFinite(x) ? `${signedFixed(x * 100, d)}%` : "–");
const share = (x: number | null | undefined) => (typeof x === "number" && Number.isFinite(x) ? `${Math.round(x * 100)}%` : "–");
const num = (x: unknown): number | null => (typeof x === "number" && Number.isFinite(x) ? x : typeof x === "string" && x.trim() && Number.isFinite(Number(x)) ? Number(x) : null);

async function kvMany(sql: Sql, keys: readonly string[]): Promise<Map<string, { value: unknown; at: string }>> {
  const rows = await sql<{ key: string; value: unknown; at: string }>`select key, value, at::text as at from kv where key = any(${[...keys]}::text[])`;
  return new Map(rows.map((r) => [r.key, { value: asJson<unknown>(r.value), at: r.at }]));
}
async function kvSet(sql: Sql, key: string, value: unknown): Promise<void> {
  await sql`insert into kv (key, value, at) values (${key}, ${JSON.stringify(value)}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`;
}

const defaultDeps: Required<BoardDeps> = {
  register: async () => {
    const raw = (await import("../../research/register.json?raw")).default as string;
    return ((JSON.parse(raw) as { entries?: RegisterEntry[] }).entries ?? []).filter((e) => typeof e?.id === "string");
  },
  verdict: async (id, entries) => (await import("./test-ledger.ts")).verdictFor(id, entries),
  listed: async () => (await import("./cheap-universe-data.ts")).cheapUniverse.markets.map((m) => ({ s: m.s, n: m.n })),
  edge: async () => (await import("./edge-ledger-results.ts")).edgeLedger,
};

// ------------------------------------------------------------------ what passed, in one line, from the results files

async function passedLine(def: SignalDef): Promise<{ line: string; caveat: string | null }> {
  try {
    if (def.source === "options-top-fifth") {
      const r = (await import("./options-lean-results.ts")).optionsLeanResults;
      const c = r.cells.find((x) => x.label === def.part);
      if (!c) return { line: r.siteSentence, caveat: null };
      const cost = c.afterCost && !c.afterCost.pass ? " After a 0.5% cost it did not clear the bar." : "";
      return { line: `On ${r.from ?? "–"} to ${r.to ?? "–"} (survivors only), the top fifth by call share beat the same-day average by ${pct(c.whole.mean, 2)} over the next 20 sessions (t ${c.whole.t ?? "–"}, both halves cleared).${cost}`, caveat: "Today's list is the session's ranking; the test entered at the next session's close." };
    }
    if (def.source === "kalshi-dear") {
      const r = (await import("./h9-maker-taker-results.ts")).h9MakerTaker;
      const c = r.cells.find((x) => x.label === def.part) as { halves?: Record<string, { mean?: number; t?: number; avgPrice?: number; hitRate?: number }> } | undefined;
      const post = c?.halves?.post;
      const pre = c?.halves?.pre;
      return {
        line: `In Kalshi's fills since May 2025 (weather, crypto and economic series, at least 24 hours before the close), the maker who bought at 91-99¢ earned ${pct(post?.mean, 1)} per dollar after the fee (t ${post?.t ?? "–"}); before May 2025 the same side earned ${pct(pre?.mean, 1)} (t ${pre?.t ?? "–"}).`,
        caveat: `${r.mustAlsoReport.queue} ${r.mustAlsoReport.favouriteLoss}`,
      };
    }
    if (def.source === "breakout") {
      const r = (await import("./breakout-results.ts")).breakoutResults;
      const rule = r.classes[def.arg!.kind!]?.rules.find((x) => x.id === def.arg!.rule);
      const n = rule ? rule.halves.reduce((a, h) => a + (h.n ?? 0), 0) : null;
      const rates = rule ? rule.halves.map((h) => `${share(h.rate)} against ${share(h.baseRate)}`).join(" and ") : "–";
      return {
        line: `On five years of history it came before a sharp rise more often than its class in both halves (${rates}, ${n ?? "–"} flags; ${sureHalves(rule?.halves[0]?.z, rule?.halves[1]?.z)})${rule && !rule.beatAverage ? ", but it did not beat the average return" : ""}.`,
        caveat: r.flaws[0] ?? null,
      };
    }
    if (def.source === "cheap-arm") {
      const r = (await import("./cheap-stocks-results.ts")).cheapStocksResults;
      const a = r.arms.find((x) => x.id === def.arg!.arm) as { first?: { rate: number; baseRate: number; z?: number }; second?: { rate: number; baseRate: number; z?: number } } | undefined;
      return {
        line: `On history its flags jumped 30% within 20 sessions ${share(a?.first?.rate)} and ${share(a?.second?.rate)} of the time in the two halves, against ${share(a?.first?.baseRate)} and ${share(a?.second?.baseRate)} for any cheap stock (${sureHalves(a?.first?.z, a?.second?.z)}).`,
        caveat: "History is flattered by missing dead companies; the register calls the forward record the final word.",
      };
    }
    if (def.source === "rule-sweep") {
      const r = (await import("./rule-sweep-results.ts")).ruleSweepResults;
      const passed = r.rules.filter((x) => x.verdict === "PASS");
      return {
        line: `${passed.length} of ${r.rules.length} rules passed on ${r.from} to ${r.to} (both halves and the shuffles): ${passed.map((x) => `${x.id} ${x.label.toLowerCase()} (${pct(x.gap.whole, 2)} a month over the average stock, weaker half t ${x.t.min.toFixed(1)})`).join("; ")}.`,
        caveat: "Rules that pick fallen or wild stocks are the ones a list of today's survivors flatters most.",
      };
    }
    if (def.source === "earnings-record") {
      const r = (await import("./earnings-beat-results.ts")).earningsBeatResults;
      const three = r.byK.find((x) => x.k === 3);
      return { line: `Companies that beat in each of their last three reports beat the next forecast ${share(three?.beat)} of the time (${three?.n ?? "–"} quarters), against ${share(r.baseRate)} for every company; the gap held in both halves (${sureHalves(r.halves[0]?.z, r.halves[1]?.z)}).`, caveat: "Beating analysts' forecast is not the same as the share price rising." };
    }
  } catch {
    /* a results file that cannot be read gives no line */
  }
  return { line: "–", caveat: null };
}

/**
 * Why a breakout list is empty before the radar has stored a session: it reads every market once a day, a few a run,
 * and writes its list only when all are read (tabs upgrade 2026-12-07: the line used to say "no stored session yet"
 * while the day's read was part way through, which read as broken).
 */
export function radarWaitNote(stageValue: unknown): string {
  const stage = (typeof stageValue === "string" ? JSON.parse(stageValue) : stageValue) as { day?: string; cursor?: number; note?: string | null } | null | undefined;
  if (!stage?.day) return "The Explosion radar has not stored a session yet.";
  if (stage.note && /^refused/.test(stage.note)) return `The Explosion radar's read of the ${stage.day} session is paused: its price source ${stage.note}. The list appears once that read finishes.`;
  const read = typeof stage.cursor === "number" && stage.cursor > 0 ? `${stage.cursor.toLocaleString("en-US")} markets read so far` : "starting";
  return `The Explosion radar is still reading the ${stage.day} session (${read}); its list appears once every market has been read.`;
}

// ------------------------------------------------------------------ today's lists

type Lists = Record<string, { firings: Firing[]; total: number | null; asOf: string | null; emptyNote: string | null; /** Every symbol named, when the page keeps only a share. */ all?: string[] }>;

async function readLists(sql: Sql, kv: Map<string, { value: unknown; at: string }>, now: Date, listed: Array<{ s: string; n: string }>, until: number): Promise<{ lists: Lists; notes: string[] }> {
  const lists: Lists = {};
  const notes: string[] = [];
  const names = new Map(listed.map((m) => [m.s.toUpperCase(), m.n]));
  const timeLeft = () => Date.now() < until;
  const none = (emptyNote: string) => ({ firings: [], total: null, asOf: null, emptyNote });

  // Options: the newest stored OCC session, ranked as the history test ranked it.
  if (timeLeft()) {
    try {
      const [row] = await sql<{ slot: string; v: unknown }>`select slot, detail->'v' as v from estimates where kind = 'options-day' and subject = 'occ' order by slot desc limit 1`;
      if (!row) lists["options-top-fifth"] = none("No OCC session is stored yet.");
      else {
        const { ranked, rows } = topFifth(asJson<Record<string, unknown>>(row.v), listed.map((m) => m.s));
        lists["options-top-fifth"] = {
          firings: rows.slice(0, KEEP_PER_SIGNAL).map((r) => ({ symbol: r.symbol, name: names.get(r.symbol) ?? null, kind: "stock" as const, detail: `${share(r.share)} calls of ${(r.calls + r.puts).toLocaleString("en-US")} contracts · top ${Math.max(1, Math.round((1 - r.pct) * 100))}% of ${ranked}`, watchable: true })),
          total: rows.length,
          asOf: row.slot,
          emptyNote: rows.length ? null : `Fewer than 100 contracts for every listed stock on ${row.slot}.`,
          all: rows.map((r) => r.symbol),
        };
      }
    } catch (e) {
      lists["options-top-fifth"] = none("The stored OCC session could not be read.");
      notes.push(`options: ${e instanceof Error ? e.message : "unreadable"}`);
    }
  }

  // Kalshi: contracts whose dearer side is priced 91-99¢ now, a day or more before the close, in the categories the
  // test kept (Kalshi's own category label, a looser match than the test's series rule).
  if (timeLeft()) {
    try {
      const after = new Date(now.getTime() + 24 * 3600_000).toISOString();
      const rows = await sql<{ id: string; event: string; outcome: string; price: number; closes_at: string; url: string; n: number }>`
        select id, event, outcome, price, closes_at::text as closes_at, url, count(*) over ()::int as n from bets
        where venue = 'kalshi' and price is not null and ((price >= 0.91 and price <= 0.99) or (price >= 0.01 and price <= 0.09))
          and closes_at > ${after}::timestamptz
          and (category ilike '%weather%' or category ilike '%climate%' or category ilike '%crypto%' or category ilike '%econom%')
        order by volume_day desc limit ${KEEP_PER_SIGNAL}`;
      const [seen] = await sql<{ at: string | null }>`select max(seen_at)::text as at from bets where venue = 'kalshi'`;
      lists["kalshi-dear"] = {
        firings: rows.map((r) => {
          const yesDear = r.price >= 0.91;
          const dear = yesDear ? r.price : 1 - r.price;
          return { symbol: r.id, name: `${r.event}${r.outcome ? ` — ${r.outcome}` : ""}`, kind: "contract" as const, detail: `${yesDear ? "Yes" : "No"} at ${Math.round(dear * 100)}¢ (from the stored price) · closes ${String(r.closes_at).slice(0, 10)}`, watchable: false, url: r.url || null };
        }),
        total: rows[0]?.n ?? 0,
        asOf: seen?.at ?? null,
        emptyNote: rows.length ? null : "No stored Kalshi contract in those categories is priced 91-99¢ on one side a day or more before its close.",
      };
    } catch (e) {
      lists["kalshi-dear"] = none("The stored Kalshi list could not be read.");
      notes.push(`kalshi: ${e instanceof Error ? e.message : "unreadable"}`);
    }
  }

  // Breakout: the radar's newest session.
  const radar = kv.get(STORE_KEYS.radar)?.value as { day?: string; rows?: Array<{ id: string; name: string; kind: string; close: number; flags?: Record<string, boolean | null>; fires?: Record<string, { day: string; pivot: number | null } | undefined>; rsPercentile?: number | null }> } | undefined;
  for (const def of SIGNALS.filter((d) => d.source === "breakout")) {
    const key = `breakout:${def.arg!.rule}:${def.arg!.kind}`;
    if (!radar?.rows) {
      lists[key] = none(radarWaitNote(kv.get(STORE_KEYS.radarStage)?.value));
      continue;
    }
    const hit = radar.rows.filter((r) => r.kind === def.arg!.kind && r.flags?.[def.arg!.rule!] === true);
    lists[key] = {
      firings: hit.slice(0, KEEP_PER_SIGNAL).map((r) => {
        const fire = r.fires?.[def.arg!.rule!];
        return { symbol: r.id, name: r.name, kind: r.kind === "futures" ? ("future" as const) : r.kind === "crypto" ? ("coin" as const) : ("stock" as const), detail: `close ${closeText(r.close)}${fire ? ` · broke out ${fire.day}` : ""}${r.rsPercentile != null ? ` · strength rank ${Math.round(r.rsPercentile)}` : ""}`, watchable: true };
      }),
      total: hit.length,
      asOf: radar.day ?? null,
      emptyNote: hit.length ? null : `No market on the list trips this rule on ${radar.day ?? "the stored session"}.`,
    };
  }

  // Under $10: the newest stored session's flags per arm.
  if (timeLeft()) {
    try {
      const rows = await sql<{ kind: string; subject: string; slot: string; detail: unknown }>`
        select kind, subject, slot, detail from estimates where kind in ('cheap-a', 'cheap-b')
        and slot = (select max(slot) from estimates where kind in ('cheap-a', 'cheap-b'))`;
      for (const arm of ["A", "B"] as const) {
        const mine = rows.filter((r) => r.kind === (arm === "A" ? "cheap-a" : "cheap-b")).map((r) => ({ r, d: asJson<{ name?: string; close?: number; ret20?: number; volumeMultiple?: number; rank?: number }>(r.detail) }));
        mine.sort((a, b) => (a.d.rank ?? 1e9) - (b.d.rank ?? 1e9));
        lists[`cheap:${arm}`] = {
          all: mine.map(({ r }) => r.subject),
          firings: mine.slice(0, KEEP_PER_SIGNAL).map(({ r, d }) => ({ symbol: r.subject, name: d.name ?? names.get(r.subject) ?? null, kind: "stock" as const, detail: `$${num(d.close)?.toFixed(2) ?? "–"} · 20 sessions ${pct(num(d.ret20))}${num(d.volumeMultiple) != null ? ` · ${num(d.volumeMultiple)!.toFixed(1)}x usual volume` : ""}`, watchable: true })),
          total: mine.length,
          asOf: rows[0]?.slot ?? null,
          emptyNote: mine.length ? null : rows.length ? "This arm flagged nothing on the newest stored session." : "No cheap-stock session is stored yet.",
        };
      }
    } catch (e) {
      lists["cheap:A"] = lists["cheap:B"] = none("The stored cheap-stock flags could not be read.");
      notes.push(`cheap: ${e instanceof Error ? e.message : "unreadable"}`);
    }
  }

  // Rule sweep: the newest stored month's flags for the rules that passed.
  if (timeLeft()) {
    try {
      const passed = (await import("./rule-sweep-results.ts")).ruleSweepResults.rules.filter((r) => r.verdict === "PASS").map((r) => r.id);
      const rows = passed.length
        ? await sql<{ subject: string; slot: string; symbols: unknown }>`select subject, slot, detail->'symbols' as symbols from estimates where kind = 'rule-flag' and subject = any(${passed}::text[]) and slot = (select max(slot) from estimates where kind = 'rule-flag')`
        : [];
      const by = new Map<string, string[]>();
      for (const r of rows) for (const s of asJson<string[]>(r.symbols) ?? []) by.set(s, [...(by.get(s) ?? []), r.subject]);
      const all = [...by.entries()].sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0]));
      lists["rule-sweep"] = {
        all: all.map(([s]) => s),
        firings: all.slice(0, KEEP_PER_SIGNAL).map(([s, ids]) => ({ symbol: s, name: names.get(s) ?? null, kind: "stock" as const, detail: `rule${ids.length > 1 ? "s" : ""} ${ids.sort().join(", ")}`, watchable: true })),
        total: all.length,
        asOf: rows[0]?.slot ?? null,
        emptyNote: rows.length ? (all.length ? null : "The passed rules flag no stock this month.") : "No month of rule flags is stored yet.",
      };
    } catch (e) {
      lists["rule-sweep"] = none("The stored rule flags could not be read.");
      notes.push(`rule sweep: ${e instanceof Error ? e.message : "unreadable"}`);
    }
  }

  // Earnings: stored chances from a three-for-three record, reporting in the next 14 days.
  if (timeLeft()) {
    try {
      // sig3 (register 2026-12-23-sig3-tier-a-board-sessions): the window starts at the New York day, and the list is
      // read for the last session closed at the build, not the UTC calendar day (from 19:00 ET that names tomorrow, and
      // on a weekend no session), so Best buys' tier A matches it to the right BUY session.
      const { today, end, asOf } = earningsWindow(now.getTime());
      const rows = await sql<{ subject: string; quoted: number | null; expected: string }>`
        select subject, quoted, detail->>'expected' as expected from estimates
        where kind = 'earnings-beat' and graded_at is null and detail->>'k' = '3' and detail->>'expected' >= ${today} and detail->>'expected' <= ${end}
        order by detail->>'expected', subject limit 200`;
      lists["earnings-record"] = {
        all: rows.map((r) => r.subject),
        firings: rows.slice(0, KEEP_PER_SIGNAL).map((r) => ({ symbol: r.subject, name: names.get(r.subject) ?? null, kind: "stock" as const, detail: `reports ${r.expected} · stored chance ${share(r.quoted)}`, watchable: true })),
        total: rows.length,
        asOf,
        emptyNote: rows.length ? null : "No stored company with a three-for-three record reports in the next 14 days. Only companies whose page has been opened are stored.",
      };
    } catch (e) {
      lists["earnings-record"] = none("The stored earnings chances could not be read.");
      notes.push(`earnings: ${e instanceof Error ? e.message : "unreadable"}`);
    }
  }
  return { lists, notes };
}

const listKey = (def: SignalDef): string =>
  def.source === "breakout" ? `breakout:${def.arg!.rule}:${def.arg!.kind}` : def.source === "cheap-arm" ? `cheap:${def.arg!.arm}` : def.source === "kalshi-dear" ? "kalshi-dear" : def.source;

// ------------------------------------------------------------------ forward records, from the stores they keep

type Stat = { n?: number; mean?: number | null; t?: number | null };
type Strategy = { mm?: { fills?: number; settled?: number; markets?: number; fillMarkets?: number; all?: Stat; state?: string }; lead?: { intervals?: number; pairs?: number; state?: string }; flow?: { events?: number; markets?: number; afterCost?: Stat; state?: string } };
type CheapArm = { written?: number; graded?: number; jumps?: number; jumpRate?: number | null; status?: string; statusNote?: string };
type CheapTally = { arms?: Record<string, CheapArm>; base?: { jumpRate?: number | null } };
type BreakoutTally = { daysGraded?: number; rules?: Array<{ id: string; kind: string; verdict: string; compare?: { n?: number; rate?: number | null; baseRate?: number | null } }> };
type OptionsTally = { arms?: Array<{ arm: string; written?: number; graded?: number; beatBase?: number | null; status?: string }> };
type ExploderTally = { weeksWritten?: number; weeksGraded?: number; status?: string; picks?: { explodeRate?: number | null }; base?: { explodeRate?: number | null }; statusNote?: string };
type SentimentTally = { status?: string; written?: number; counted?: number; graded?: number; gapB?: { n?: number; mean?: number | null; t?: number | null }; note?: string };

const MM_ID = "2026-12-06-paper-market-making";

/**
 * The paper market maker's line. The store's `markets` is the count of markets with a SETTLED fill, so "0 markets"
 * beside 92 fills read as a contradiction: the fills' own market count (`fillMarkets`, stored from 2026-12-08) is
 * named with the fills and the settled count with the settled fills.
 */
export function mmNote(mm: NonNullable<Strategy["mm"]>): string {
  const fills = num(mm.fills);
  const fillMarkets = num(mm.fillMarkets);
  const settled = num(mm.settled) ?? 0;
  const settledMarkets = num(mm.markets) ?? 0;
  const head = fills != null && fillMarkets != null ? `${fills} paper fills in ${fillMarkets} markets` : `${fills ?? "–"} paper fills`;
  const result = settled > 0 ? `${settled} settled in ${settledMarkets} markets; settled result per contract so far ${pct(num(mm.all?.mean), 2)}${num(mm.all?.t) != null ? ` (t ${num(mm.all?.t)!.toFixed(2)})` : ""}` : "none settled yet, so no result";
  return `${head}; ${result}.`;
}

function strategyForward(kv: Map<string, { value: unknown }>, which: "mm" | "lead" | "flow", registerId: string): Partial<ForwardRecord> | null {
  const s = kv.get(STORE_KEYS.strategy)?.value as Strategy | undefined;
  if (!s) return null;
  if (which === "mm" && s.mm) return { registerId, status: forwardWord(s.mm.state), firings: num(s.mm.fills), graded: num(s.mm.settled), unit: "paper fills", note: mmNote(s.mm) };
  if (which === "lead" && s.lead) return { registerId, status: forwardWord(s.lead.state), firings: num(s.lead.intervals), unit: "intervals", note: `${num(s.lead.pairs) ?? "–"} pairs so far.` };
  if (which === "flow" && s.flow) return { registerId, status: forwardWord(s.flow.state), firings: num(s.flow.events), unit: "events", note: `${num(s.flow.markets) ?? "–"} markets; after-cost result so far ${pct(num(s.flow.afterCost?.mean), 2)}.` };
  return null;
}

/** Folds several arms' or rules' states into one: void if all void, running while any is, failed if all failed, else passed (in part). */
export function combinedStatus(words: ForwardWord[]): ForwardWord {
  if (!words.length) return "running";
  if (words.every((w) => w === "void")) return "void";
  if (words.some((w) => w === "running" || w === "not started")) return "running";
  if (words.some((w) => w === "passed")) return "passed";
  if (words.every((w) => w === "failed" || w === "void")) return "failed";
  return "too few to tell";
}

async function signalForwards(sql: Sql, kv: Map<string, { value: unknown }>): Promise<Record<string, ForwardRecord>> {
  const out: Record<string, ForwardRecord> = {};
  for (const def of SIGNALS) {
    let f: ForwardRecord = emptyForward(def.forwardRegisterId);
    try {
      if (def.source === "options-top-fifth") {
        const t = kv.get(STORE_KEYS.sentimentTally)?.value as SentimentTally | undefined;
        f = t
          ? { ...f, firings: num(t.written), graded: num(t.counted), unit: "sessions", measure: "the top fifth's 20-session return against every listed stock the same day", note: num(t.gapB?.n) ? `Mean gap so far ${pct(num(t.gapB?.mean), 2)}${num(t.gapB?.t) != null ? ` (t ${num(t.gapB?.t)!.toFixed(2)})` : ""} over ${num(t.gapB?.n)} counted sessions.` : "Nothing graded yet." }
          : { ...f, note: "Not started: the sentiment test's first session is 2026-12-07." };
      } else if (def.source === "kalshi-dear") {
        const s = strategyForward(kv, "mm", MM_ID);
        f = s ? { ...f, ...s, status: "running", note: `${s.note ?? ""} Its own verdict: ${s.status}.`.trim() } : f;
      } else if (def.source === "breakout") {
        const t = kv.get(STORE_KEYS.breakoutTally)?.value as BreakoutTally | undefined;
        const r = t?.rules?.find((x) => x.id === def.arg!.rule && x.kind === def.arg!.kind);
        f = r
          ? { ...f, status: forwardWord(r.verdict), graded: num(r.compare?.n), unit: "flagged rows", hitRate: num(r.compare?.rate), baseRate: num(r.compare?.baseRate), measure: def.arg!.kind === "equity" ? "a close 50% higher within 60 sessions, flagged against every graded row of its class" : "a rise of two typical 60-bar moves, flagged against every graded row of its class", note: `${num(t?.daysGraded) ?? 0} sessions graded in all.` }
          : { ...f, note: "Nothing graded yet: the first session is 2026-12-07 and each is graded 60 sessions later." };
      } else if (def.source === "cheap-arm") {
        const t = kv.get(STORE_KEYS.cheapTally)?.value as CheapTally | undefined;
        const a = t?.arms?.[def.arg!.arm!];
        f = a
          ? { ...f, status: forwardWord(a.status), firings: num(a.written), graded: num(a.graded), unit: "flags", hitRate: num(a.jumpRate), baseRate: num(t?.base?.jumpRate), measure: "jumped 30% within 20 sessions, against every cheap stock the same days", note: a.statusNote ?? null }
          : { ...f, note: "The record's counts are kept when the Under $10 page is opened; none are stored yet." };
      } else if (def.source === "rule-sweep") {
        const passed = (await import("./rule-sweep-results.ts")).ruleSweepResults.rules.filter((r) => r.verdict === "PASS").map((r) => r.id);
        const [c] = passed.length ? await sql<{ stored: number; graded: number; hits: number }>`select count(*)::int as stored, count(*) filter (where graded_at is not null and hit is not null)::int as graded, count(*) filter (where hit)::int as hits from estimates where kind = 'rule-flag' and subject = any(${passed}::text[])` : [];
        f = { ...f, firings: num(c?.stored), graded: num(c?.graded), unit: "rule-months", hitRate: c?.graded ? c.hits / c.graded : null, measure: "months whose flagged stocks beat the average stock the next month" };
      } else if (def.source === "earnings-record") {
        const [c] = await sql<{ open3: number; graded3: number; hits3: number; graded: number; hits: number }>`
          select count(*) filter (where graded_at is null and detail->>'k' = '3')::int as open3,
                 count(*) filter (where graded_at is not null and hit is not null and detail->>'k' = '3')::int as graded3,
                 count(*) filter (where hit and detail->>'k' = '3')::int as hits3,
                 count(*) filter (where graded_at is not null and hit is not null)::int as graded,
                 count(*) filter (where hit)::int as hits
          from estimates where kind = 'earnings-beat'`;
        f = { ...f, firings: c ? c.open3 + c.graded3 : null, graded: num(c?.graded3), unit: "companies", hitRate: c?.graded3 ? c.hits3 / c.graded3 : null, baseRate: c?.graded ? c.hits / c.graded : null, measure: "beat the forecast: three-for-three companies against every stored company" };
      }
    } catch {
      /* the record could not be read; its counts stay "–" */
    }
    out[def.id] = f;
  }
  return out;
}

/** Counts for the scoreboard, by register id, from the stores each forward test keeps. Missing ones show "–". */
export function scoreCounts(kv: Map<string, { value: unknown }>): Record<string, Partial<ForwardRecord>> {
  const out: Record<string, Partial<ForwardRecord>> = {};
  const bt = kv.get(STORE_KEYS.breakoutTally)?.value as BreakoutTally | undefined;
  if (bt) {
    const judged = (bt.rules ?? []).filter((r) => forwardWord(r.verdict) !== "running");
    out["2026-12-05-breakout-rules-forward"] = { graded: num(bt.daysGraded), unit: "sessions", note: `${judged.length} of ${bt.rules?.length ?? 0} rule-and-class records judged.`, status: judged.length && judged.length === (bt.rules?.length ?? 0) ? combinedStatus(judged.map((r) => forwardWord(r.verdict))) : "running" };
  }
  const ct = kv.get(STORE_KEYS.cheapTally)?.value as CheapTally | undefined;
  if (ct?.arms) {
    const arms = Object.values(ct.arms);
    const graded = arms.reduce((s, a) => s + (num(a.graded) ?? 0), 0);
    const jumps = arms.reduce((s, a) => s + (num(a.jumps) ?? 0), 0);
    out["2026-12-02-cheap-stock-jump"] = { firings: arms.reduce((s, a) => s + (num(a.written) ?? 0), 0), graded, unit: "flags", hitRate: graded ? jumps / graded : null, baseRate: num(ct.base?.jumpRate), measure: "jumped 30% within 20 sessions, both arms, against every cheap stock", status: combinedStatus(arms.map((a) => forwardWord(a.status))), note: Object.entries(ct.arms).map(([id, a]) => `arm ${id}: ${a.status ?? "–"}`).join("; ") };
  }
  const ot = kv.get(STORE_KEYS.optionsTally)?.value as OptionsTally | undefined;
  if (ot?.arms?.length) {
    const graded = ot.arms.reduce((s, a) => s + (num(a.graded) ?? 0), 0);
    const beat = ot.arms.reduce((s, a) => s + (num(a.beatBase) ?? 0) * (num(a.graded) ?? 0), 0);
    out["2026-12-02-options-unusual-forward"] = { firings: ot.arms.reduce((s, a) => s + (num(a.written) ?? 0), 0), graded, unit: "flags", hitRate: graded ? beat / graded : null, measure: "flags whose 5-session return beat the same-day average (calls and puts arms together)", status: combinedStatus(ot.arms.map((a) => forwardWord(a.status))), note: ot.arms.map((a) => `${a.arm}: ${a.status ?? "–"}`).join("; ") };
  }
  const et = kv.get(STORE_KEYS.exploderTally)?.value as ExploderTally | undefined;
  if (et) out["2026-12-02-exploder-score-forward"] = { firings: num(et.weeksWritten), graded: num(et.weeksGraded), unit: "weeks", hitRate: num(et.picks?.explodeRate), baseRate: num(et.base?.explodeRate), measure: "picks that rose sharply within 60 sessions, against every eligible stock", status: forwardWord(et.status), note: et.statusNote ?? null };
  const st = kv.get(STORE_KEYS.sentimentTally)?.value as SentimentTally | undefined;
  if (st) out["2026-12-06-sentiment-agreement-forward"] = { firings: num(st.written), graded: num(st.counted), unit: "sessions", status: forwardWord(st.status), note: st.note ?? null };
  const mm = strategyForward(kv, "mm", MM_ID);
  if (mm) out[MM_ID] = mm;
  const lead = strategyForward(kv, "lead", "2026-12-06-cross-venue-lead-lag");
  if (lead) out["2026-12-06-cross-venue-lead-lag"] = lead;
  const flow = strategyForward(kv, "flow", "2026-12-06-large-trade-imbalance");
  if (flow) out["2026-12-06-large-trade-imbalance"] = flow;
  return out;
}

/**
 * Forward records whose estimates rows carry no register id, but whose register entry names the one kind they write
 * (backlog 2026-12-14, from tabs3: the Scoreboard read a count for ~10 of 116 tests). gradesRows: the grader stamps
 * graded_at on these same rows; false: grading lands in a separate record, so no graded count is read from them.
 */
export const KIND_RECORDS: Record<string, { kind: string; registerId: string; unit: string; gradesRows: boolean }> = {
  "swing-setups-day": { kind: "swing-setups-day", registerId: "2026-12-08-swing-setups-forward", unit: "sessions", gradesRows: true },
  "drivers-day": { kind: "drivers-day", registerId: "2026-12-07-drivers-ensemble-forward", unit: "sessions", gradesRows: true },
  "squeeze-watch-day": { kind: "squeeze-watch-day", registerId: "2026-12-07-squeeze-watch-forward", unit: "sessions", gradesRows: true },
  "squeeze-v2-day": { kind: "squeeze-v2-day", registerId: "2026-12-07-squeeze-v2-forward", unit: "sessions", gradesRows: true },
  "squeeze-v3-day": { kind: "squeeze-v3-day", registerId: "2026-12-08-squeeze-v3-forward", unit: "sessions", gradesRows: true },
  "big-calls-event": { kind: "big-calls-event", registerId: "2026-12-07-big-calls-forward", unit: "events", gradesRows: true },
  "coverage-spike-day": { kind: "coverage-spike-day", registerId: "2026-12-08-coverage-spike-forward", unit: "days", gradesRows: false },
  "explosive-v2-week": { kind: "explosive-v2-week", registerId: "2026-12-07-explosive-v2-forward", unit: "weeks", gradesRows: false },
  "unusual-cluster-day": { kind: "unusual-cluster-day", registerId: "2026-12-07-unusual-clusters-forward", unit: "sessions", gradesRows: false },
};

/**
 * Written and graded counts from the estimates table: rows whose detail carries a registerId (read through the
 * estimates_register_id index, migration 0113), then the kinds above. Never a hit rate: what a hit is lives in each
 * record. A failed read gives nothing, so those rows keep "no count read onto this board".
 */
export async function estimateCounts(sql: Sql): Promise<Record<string, Partial<ForwardRecord>>> {
  const out: Record<string, Partial<ForwardRecord>> = {};
  try {
    const byId = await sql<{ id: string; written: number; graded: number }>`select detail->>'registerId' as id, count(*)::int as written, count(*) filter (where graded_at is not null)::int as graded from estimates where detail ? 'registerId' group by 1`;
    for (const r of byId) if (r.id) out[r.id] = { firings: r.written, graded: r.graded, unit: "stored rows" };
    const kinds = Object.keys(KIND_RECORDS);
    const byKind = await sql<{ kind: string; written: number; graded: number }>`select kind, count(*)::int as written, count(*) filter (where graded_at is not null)::int as graded from estimates where kind = any(${kinds}::text[]) group by kind`;
    for (const r of byKind) {
      const k = KIND_RECORDS[r.kind];
      if (!k || out[k.registerId]) continue;
      out[k.registerId] = k.gradesRows ? { firings: r.written, graded: r.graded, unit: k.unit } : { firings: r.written, graded: null, unit: k.unit, note: "Written rows counted here; they are graded in a separate record, read on the test's own page." };
    }
  } catch {
    /* counts stay unread */
  }
  return out;
}

// ------------------------------------------------------------------ the step

export async function computeBoard(sql: Sql, opts: { now?: Date; until?: number; deps?: BoardDeps } = {}): Promise<{ board: BoardStore; alerts: AlertStore }> {
  const now = opts.now ?? new Date();
  const until = opts.until ?? Date.now() + 15_000;
  const deps = { ...defaultDeps, ...(opts.deps ?? {}) };
  // e2e3: New York's date (e2e3/board-day.ts), the day buying windows and the scan use; the UTC date ran a day ahead
  // every evening from 7 pm New York.
  const day = (await import("./e2e3/board-day.ts")).boardDayOf(now.getTime());
  const entries = await deps.register();
  const verdicts: Record<string, VerdictRead & { name?: string | null }> = {};
  for (const e of entries) verdicts[e.id] = await deps.verdict(e.id, entries);

  const kv = await kvMany(sql, [...Object.values(STORE_KEYS), ALERTS_KEY]);
  const forwards = await signalForwards(sql, kv);
  const { on, dropped } = qualify(SIGNALS, verdicts, forwards, entries);
  const listed = await deps.listed();
  const { lists, notes } = await readLists(sql, kv, now, listed, until);

  const signals: BoardSignal[] = [];
  const named = new Map<string, string[]>();
  for (const q of on) {
    const l = lists[listKey(q.def)] ?? { firings: [], total: null, asOf: null, emptyNote: "Not read this run: out of time." };
    if (l.all) named.set(q.def.id, l.all);
    const p = await passedLine(q.def);
    signals.push({ id: q.def.id, name: q.def.name, lists: q.def.lists, registerId: q.def.registerId, verdictWord: q.verdict.verdict, passedLine: p.line, caveat: p.caveat, firings: l.firings, total: l.total, asOf: l.asOf, emptyNote: l.emptyNote, forward: q.forward, forwardNote: q.def.forwardNote, forwardDecides: q.def.forwardDecides });
  }
  const scoreboard = scoreRows(entries, verdicts, { ...(await estimateCounts(sql)), ...scoreCounts(kv) }, day, [...new Set(SIGNALS.filter((d) => d.forwardDecides && d.forwardRegisterId).map((d) => d.forwardRegisterId!))]);
  const board: BoardStore = { at: now.toISOString(), day, line: BOARD_LINE, signals, dropped: dropped.map((d) => ({ id: d.def.id, name: d.def.name, registerId: d.def.registerId, why: d.why })), scoreboard, notes };

  // Alerts: every symbol a board signal named (all of it, not only the page's share), big day moves, flips. Edge audit
  // 2026-12-08: only a signal with a real edge after costs (src/lib/edge-ledger-results.ts) raises an "on today's
  // board" alert; the others are context on the page and do not notify.
  const edgeLedger = await deps.edge();
  const firings: Array<BoardFiring & { asOf: string }> = signals.filter((s) => isPick(edgeForSignal(edgeLedger, s.id)?.verdict)).map((s) => ({
    signalId: s.id,
    signalName: s.name,
    asOf: s.asOf?.slice(0, 10) ?? day,
    items: named.has(s.id) && s.firings.every((f) => f.watchable) ? named.get(s.id)!.map((sym) => ({ symbol: sym, watchable: true })) : s.firings.map((f) => ({ symbol: f.symbol, name: f.name, watchable: f.watchable })),
  }));
  const spikes = kv.get(STORE_KEYS.spikes)?.value as { day?: string; rows?: Array<{ symbol: string; ret1: number }> } | undefined;
  const moves: DayMove[] = (spikes?.rows ?? []).map((r) => ({ symbol: r.symbol, name: listed.find((m) => m.s === r.symbol)?.n ?? null, ret1: r.ret1 }));
  const prevAlerts = kv.get(ALERTS_KEY)?.value as AlertStore | undefined;
  const sToday = sentimentLists(kv.get(STORE_KEYS.sentimentToday)?.value);
  // The day before is the last stored list from a different day: kept forward until the lists' day changes.
  const sBefore = prevAlerts?.sentiment && sToday && prevAlerts.sentiment.day !== sToday.day ? prevAlerts.sentiment : (prevAlerts?.sentimentBefore ?? null);
  // The squeeze watch's two kinds (squeeze.server.ts writes them; browsers show them only when switched on).
  const [sq] = await sql<{ value: unknown }>`select value from kv where key = 'squeeze-alerts'`;
  const sqEvents = ((sq ? asJson<{ events?: AlertEvent[] }>(sq.value) : null)?.events ?? []).filter((e) => e && typeof e.id === "string" && (e.kind === "squeeze-watch" || e.kind === "momentum-confirmed"));
  // The after-hours mover kind (after-hours.server.ts writes it each extended-hours read; off in browsers until switched on).
  const [ah] = await sql<{ value: unknown }>`select value from kv where key = 'after-hours-alerts'`;
  const ahEvents = ((ah ? asJson<{ events?: AlertEvent[] }>(ah.value) : null)?.events ?? []).filter((e) => e && typeof e.id === "string" && e.kind === "after-hours-mover");
  // A commodity crossing the Tight line in Potential shortages (shortages.server.ts writes it; off in browsers until switched on).
  const [sh] = await sql<{ value: unknown }>`select value from kv where key = 'shortages-alerts'`;
  const shEvents = ((sh ? asJson<{ events?: AlertEvent[] }>(sh.value) : null)?.events ?? []).filter((e) => e && typeof e.id === "string" && e.kind === "shortage-level");
  const groups = [firings.flatMap((f) => boardEvents(f.asOf, [f])), moveEvents(spikes?.day ?? day, moves), sentimentEvents(sToday, sBefore), sqEvents, ahEvents, shEvents];
  const events = mergeEvents(groups, KEEP_EVENTS);
  const alerts: AlertStore = {
    at: now.toISOString(),
    day,
    events,
    counts: { board: events.filter((e) => e.kind === "board").length, move: events.filter((e) => e.kind === "move").length, sentiment: events.filter((e) => e.kind === "sentiment").length },
    sentiment: sToday,
    sentimentBefore: sBefore,
    sentimentNote: sToday ? "Options-and-media flips compare today's agreement lists with the last stored day's. The agreement label is untested context." : "No options-and-media list is stored yet, so no flip can be found.",
  };
  return { board, alerts };
}

/** The Sentiment builder's stored "factors agree" lists (kv "sentiment-today"), read defensively. */
export function sentimentLists(v: unknown): SentimentLists | null {
  const o = v as { day?: unknown; bullish?: Array<{ symbol?: unknown }>; bearish?: Array<{ symbol?: unknown }> } | null | undefined;
  if (!o || typeof o.day !== "string" || !Array.isArray(o.bullish) || !Array.isArray(o.bearish)) return null;
  const syms = (xs: Array<{ symbol?: unknown }>) => xs.map((x) => x?.symbol).filter((s): s is string => typeof s === "string");
  return { day: o.day, bullish: syms(o.bullish), bearish: syms(o.bearish) };
}

/**
 * Collector step "board": works the board, the alerts and the scoreboard out at most every FRESH_MS and keeps them.
 * Keeps to its time budget: a source not reached in time keeps its previous list.
 */
export async function collectBoard(sql: Sql, opts: { now?: Date; budgetMs?: number; force?: boolean; deps?: BoardDeps; notify?: boolean } = {}): Promise<string> {
  const now = opts.now ?? new Date();
  const started = Date.now();
  const until = started + Math.max(0, opts.budgetMs ?? 15_000);
  if (!opts.force) {
    const [kept] = await sql<{ at: string | null; day: string | null }>`select value->>'at' as at, value->>'day' as day from kv where key = ${BOARD_KEY}`;
    const age = kept?.at ? now.getTime() - Date.parse(kept.at) : NaN;
    if (kept && kept.day === (await import("./e2e3/board-day.ts")).boardDayOf(now.getTime()) && age >= 0 && age < FRESH_MS) return "board up to date";
  }
  if (until - Date.now() < 2000) return "board skipped: out of time";
  const { board, alerts } = await computeBoard(sql, { now, until, deps: opts.deps });
  // A list that was not reached in time keeps yesterday's run's list rather than going blank.
  const [prev] = await sql<{ value: unknown }>`select value from kv where key = ${BOARD_KEY}`;
  const old = prev ? asJson<BoardStore>(prev.value) : null;
  for (const s of board.signals) {
    if (s.total == null && s.emptyNote === "Not read this run: out of time.") {
      const o = old?.signals.find((x) => x.id === s.id);
      if (o) Object.assign(s, { firings: o.firings, total: o.total, asOf: o.asOf, emptyNote: o.emptyNote });
    }
  }
  await kvSet(sql, BOARD_KEY, board);
  await kvSet(sql, ALERTS_KEY, alerts);
  let mailed = "";
  if (opts.notify !== false) {
    try {
      mailed = await (await import("./alerts-notify.server.ts")).notifyAlerts(sql, alerts);
    } catch {
      mailed = "alert mail could not be sent";
    }
  }
  return `board: ${board.signals.length} signals on, ${board.dropped.length} dropped, ${board.scoreboard.length} forward tests; ${alerts.events.length} alert events${mailed ? `; ${mailed}` : ""}`;
}

// ------------------------------------------------------------------ page reads (one row each)

export async function loadBoardToday(sql: Sql): Promise<BoardStore | null> {
  const [row] = await sql<{ value: unknown }>`select value from kv where key = ${BOARD_KEY}`;
  return row ? asJson<BoardStore>(row.value) : null;
}

export type AlertsView = { at: string | null; day: string | null; counts: AlertStore["counts"] | null; sentimentNote: string | null; watched: AlertEvent[]; others: AlertEvent[] };

/**
 * Today's events for the given watched symbols, and the first `othersMax` of the rest; filtered in the database, so
 * the page receives only what it shows. One read of one row.
 */
export async function loadAlertsFor(sql: Sql, symbols: readonly string[], othersMax = 60): Promise<AlertsView> {
  const want = [...new Set(symbols.map((s) => String(s).trim().toUpperCase()).filter((s) => /^[A-Z0-9.=^-]{1,20}$/.test(s)))].slice(0, 300);
  const [row] = await sql<{ at: string | null; day: string | null; counts: unknown; note: string | null; watched: unknown; others: unknown }>`
    select value->>'at' as at, value->>'day' as day, value->'counts' as counts, value->>'sentimentNote' as note,
      coalesce((select jsonb_agg(e order by i) from jsonb_array_elements(value->'events') with ordinality as x(e, i) where e->>'symbol' = any(${want}::text[])), '[]'::jsonb) as watched,
      coalesce((select jsonb_agg(e order by i) from (select e, i from jsonb_array_elements(value->'events') with ordinality as y(e, i) where not (e->>'symbol' = any(${want}::text[])) order by i limit ${othersMax}) z), '[]'::jsonb) as others
    from kv where key = ${ALERTS_KEY}`;
  if (!row) return { at: null, day: null, counts: null, sentimentNote: null, watched: [], others: [] };
  return { at: row.at, day: row.day, counts: row.counts == null ? null : asJson<AlertStore["counts"]>(row.counts), sentimentNote: row.note, watched: asJson<AlertEvent[]>(row.watched) ?? [], others: asJson<AlertEvent[]>(row.others) ?? [] };
}
