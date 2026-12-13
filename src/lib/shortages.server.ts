// Potential shortages: the store side (2026-12-12; research/shortages-design.md).
//
// THE PAGE reads kept copies only (kv): the Commodities tab's own feeds, the Weather tab's drought feed, the
// supply-shock watch's headline store, and this file's three small stores. A page view makes no outside request.
//
// COLLECTOR STEP "shortages" (after "commodities" and "supply shock"):
//   1. EIA days of supply for crude, gasoline and distillate: three more weekly history pages on www.eia.gov, the
//      host and page shape the petroleum feed already reads (one at a time, every 6 hours at most, a refusal pauses
//      the feed for a day and is never worked round). Kept as feed:commod-eia-days.
//   2. The curve log: each market's annualised roll yield, once per close date, so the CHANGE in backwardation over
//      20 sessions can be shown. Yahoo drops expired contract months, so this history exists only from the first run.
//   3. The forward record 2026-12-12-shortage-tightness-forward: on the first run at or after 22:00 UTC of a weekday,
//      every market's score, level and parts as shown, written once for that day before any later close is stored.
//   4. Level changes against the last run (read by the alerts and the Today line).
//   5. The producers' events of register 2026-12-12-shortage-producers-forward (commodity-companies.server.ts), from
//      the forward record and the closes the warm job "commodity companies" keeps.
//   6. Grading of both forward records into kv "shortages:grade" (shortage-grade.ts); 7. alert events for a market
//      crossing the Tight line into kv "shortages-alerts" (merged into the alert board, off in browsers by default).
import type { Sql } from "./db.ts";
import { loadFeed, type FeedDeps, type FeedView } from "./feed-cache.server.ts";
import { COMMODITIES, type CotRead, type Curve, type PriceRow } from "./outside/commodities.ts";
import { looksLikeChallenge, parseEiaLeaf, weeklyStat, type BalanceSheet, type GasStorage, type MeatSheet, type WeeklyStat } from "./outside/commodity-supply.ts";
import { FeedRefused } from "./feed-cache.server.ts";
import type { DroughtView } from "./outside/weather-sweep.ts";
import type { PinkView, WorldSeries } from "./outside/world-prices.ts";
import { IMPORTANCE, IMPORTANCE_CHECKED, MATERIAL_IDS, type MaterialId } from "./strategic-importance.ts";
import { STRATEGIC, STRATEGIC_CHECKED } from "./strategic-data.ts";
import { totalOf } from "./strategic.ts";
import { ruleLabel, type WatchRow } from "./supply-shock.ts";
import { shortageResults } from "./shortage-results.ts";
import type { ShortageGrades } from "./shortage-grade.ts";
import type { ProducerEvent } from "./commodity-companies.ts";
import type { AlertEvent } from "./board.ts";
import {
  addCurveDay, clamp, curveChange, forwardRows, levelChanges, missingPart, partsFor, priceScore, rankRows, reliancePart, rowFor, shocksPart,
  MAX_AGE_DAYS, PART_LABELS, PART_WEIGHTS, REGISTER_FORWARD,
  type CurveLog, type ForwardRow, type Level, type LevelChange, type Part, type ShockCounts, type ShortageRow,
} from "./shortages.ts";

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const ok = (x: unknown): x is number => typeof x === "number" && Number.isFinite(x);

export const DAYS_KEY = "feed:commod-eia-days";
export const CURVE_LOG_KEY = "shortages:curve-log";
export const FORWARD_KEY = "shortages:forward";
export const LEVELS_KEY = "shortages:levels";
/** The forward record starts with the first weekday on or after this date that the step runs after 22:00 UTC. */
export const FORWARD_FIRST_DAY = "2026-12-14";
export const FORWARD_HOUR_UTC = 22;

export type DaysId = "crude" | "gasoline" | "distillate";
export const EIA_DAYS: Record<DaysId, { series: string; name: string; page: string }> = {
  crude: { series: "W_EPC0_VSD_NUS_DAYS", name: "US days of supply of crude oil (excluding the SPR)", page: "https://www.eia.gov/dnav/pet/hist/LeafHandler.ashx?n=PET&s=W_EPC0_VSD_NUS_DAYS&f=W" },
  gasoline: { series: "W_EPM0_VSD_NUS_DAYS", name: "US days of supply of total gasoline", page: "https://www.eia.gov/dnav/pet/hist/LeafHandler.ashx?n=PET&s=W_EPM0_VSD_NUS_DAYS&f=W" },
  distillate: { series: "W_EPD0_VSD_NUS_DAYS", name: "US days of supply of total distillate", page: "https://www.eia.gov/dnav/pet/hist/LeafHandler.ashx?n=PET&s=W_EPD0_VSD_NUS_DAYS&f=W" },
};
export const EIA_DAYS_IDS: DaysId[] = ["crude", "gasoline", "distillate"];
export type DaysData = Partial<Record<DaysId, WeeklyStat>>;
const DAYS_SOURCE = "US Energy Information Administration (weekly days of supply)";

/** EIA's weekly days of supply, three pages read one at a time. The series are in days, compared in days. */
export function loadEiaDays(deps: FeedDeps = {}): Promise<FeedView<DaysData>> {
  return loadFeed<DaysData>({
    key: DAYS_KEY, source: DAYS_SOURCE, refreshMs: 6 * HOUR, budgetMs: 20000, timeoutMs: 12000,
    read: async (get) => {
      const out: DaysData = {};
      for (const id of EIA_DAYS_IDS) {
        const text = await get(EIA_DAYS[id].page, { as: "text" });
        if (typeof text !== "string") continue;
        if (looksLikeChallenge(text)) throw new FeedRefused(403, "www.eia.gov");
        const stat = weeklyStat(parseEiaLeaf(text), true);
        if (stat) out[id] = { ...stat, recent: stat.recent.slice(-8) };
      }
      return Object.keys(out).length ? out : null;
    },
  }, deps);
}

// ------------------------------------------------------------------ kv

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
  const [row] = await sql<{ value: unknown }>`select value from kv where key = ${key}`;
  return row ? asJson<T>(row.value) : null;
}
async function kvSet(sql: Sql, key: string, value: unknown): Promise<void> {
  await sql`insert into kv (key, value, at) values (${key}, ${JSON.stringify(value)}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`;
}
type Kept<T> = { at?: number; data?: T | null };
const iso = (ms: number | undefined) => (typeof ms === "number" && ms > 0 ? new Date(ms).toISOString() : null);

// ------------------------------------------------------------------ the view

export type FeedLine = { label: string; source: string; readAt: string | null; asOf: string | null };
export type ForwardStore = { rows: ForwardRow[]; days: string[] };
export type LevelStore = { last: Record<string, Level | null>; day: string | null; changes: LevelChange[] };

export type ShortagesView = {
  at: string;
  /** The futures, tightest first. */
  rows: ShortageRow[];
  /** Critical minerals and fertiliser: too few parts are free to read for a rank beside the futures. */
  limited: ShortageRow[];
  feeds: FeedLine[];
  /** Sessions kept in the curve log (20 are needed before the change in backwardation is shown). */
  curveSessions: number;
  record: { registerId: string; firstDay: string; days: number; rows: number; lastDay: string | null };
  changes: LevelChange[];
  /** The history test of the parts with history, from its generated results file. */
  history: { registerId: string; verdict: string; headline: string; scoredAt: string; fridays: number };
  weights: typeof PART_WEIGHTS;
  maxAge: typeof MAX_AGE_DAYS;
  /** The grading of both forward records (stage C); null before the step has graded once. */
  grades: ShortageGrades | null;
  /** Critical minerals: federal support on file from the Strategic materials store, by mineral row id (display only, not in the score). */
  minerals: Record<string, MineralDepth>;
};

export type MineralDepth = { companies: string[]; total: number; actions: number; newAwards: number; checked: string; awardsReadAt: string | null };

/** Federal support on file for each critical mineral: the Strategic materials list and its new-award check. Pure. */
export function mineralDepth(awards: { byTicker?: Record<string, unknown[]> } | null, awardsAt: number | null): Record<string, MineralDepth> {
  const out: Record<string, MineralDepth> = {};
  for (const id of MATERIAL_IDS) {
    const rows = STRATEGIC.filter((r) => r.materials.includes(id));
    out[`mineral:${id}`] = {
      companies: rows.map((r) => r.ticker),
      total: rows.reduce((t, r) => t + totalOf(r), 0),
      actions: rows.reduce((n, r) => n + r.actions.length, 0),
      newAwards: rows.reduce((n, r) => n + (awards?.byTicker?.[r.ticker]?.length ?? 0), 0),
      checked: STRATEGIC_CHECKED,
      awardsReadAt: iso(awardsAt ?? undefined),
    };
  }
  return out;
}

export type Kept4 = {
  prices: Kept<{ rows?: PriceRow[] }> | null;
  curves: Kept<Record<string, Curve>> | null;
  cot: Kept<CotRead[]> | null;
  petroleum: Kept<Partial<Record<string, WeeklyStat>>> | null;
  days: Kept<DaysData> | null;
  gas: Kept<GasStorage> | null;
  wasde: Kept<{ sheets?: BalanceSheet[]; meats?: MeatSheet[]; month?: string; report?: string }> | null;
  drought: Kept<DroughtView> | null;
  pink: Kept<PinkView> | null;
  shockRows: WatchRow[] | null;
  shockLastRun: string | null;
  curveLog: CurveLog;
};

/** USDA releases the WASDE between the 8th and the 12th: the month's 10th stands in for the release day. */
const wasdeDay = (month: string | undefined) => (month && /^\d{4}-\d{2}$/.test(month) ? `${month}-10` : null);

const shockCounts = (row: WatchRow | undefined, lastRun: string | null): ShockCounts | null =>
  row ? { week: row.week, relief7: row.relief7, surge: row.base.surge, rules: row.rules.map((r) => ({ id: r.id, label: ruleLabel(r.id), n: r.n })), lastRun } : null;

/** A monthly world price as a price part: its place in the last 13 months and its one-month change. */
function monthlyPricePart(now: number, name: string, list: WorldSeries[]): Part {
  const scored = list
    .map((s) => {
      const vals = s.points.map((p) => p.value).filter(ok);
      const last = vals[vals.length - 1];
      const lo = Math.min(...vals);
      const hi = Math.max(...vals);
      return vals.length >= 6 && hi > lo ? { s, place: (last - lo) / (hi - lo), score: priceScore((last - lo) / (hi - lo), s.m1) } : null;
    })
    .filter((x): x is { s: WorldSeries; place: number; score: number } => x != null);
  if (!scored.length) return missingPart("price", `no monthly price on file for ${name}`);
  const month = scored[0].s.points[scored[0].s.points.length - 1].month;
  const asOf = `${month}-28`;
  const t = Date.parse(`${asOf}T00:00:00Z`);
  const ageDays = Number.isFinite(t) ? Math.max(0, Math.floor((now - t) / DAY)) : null;
  const text = scored.map((x) => `${x.s.name} ${Math.round(x.place * 100)}% of the way up its 13-month range${ok(x.s.m1) ? ` (${x.s.m1 >= 0 ? "+" : "−"}${Math.abs(x.s.m1 * 100).toFixed(1)}% on the month)` : ""}`).join("; ");
  return {
    id: "price", label: PART_LABELS.price, weight: PART_WEIGHTS.price,
    score: Math.round(clamp(scored.reduce((s, x) => s + x.score, 0) / scored.length) * 10) / 10,
    figure: scored.length === 1 ? `${Math.round(scored[0].place * 100)}% of 13-month range` : `${scored.length} monthly prices`,
    detail: text, clause: text.split(";")[0].replace(/^./, (c) => c.toLowerCase()), ease: "the monthly price falling back",
    source: "World Bank Pink Sheet (monthly)", asOf, ageDays,
    // Monthly: the newest month is published early in the next, so it is fresh for about ten weeks.
    stale: ageDays == null || ageDays > 75,
  };
}

/** Which monthly world prices and which watch row sit beside each mineral. */
const MINERAL_EXTRAS: Partial<Record<MaterialId, { pink?: string[]; shock?: string }>> = {
  nickel: { pink: ["nickel"] },
  cobalt: { pink: ["cobalt"] },
  zinc: { pink: ["zinc"] },
  copper: { shock: "HG" },
};
const NO_PRICE: Partial<Record<MaterialId, string>> = {
  lithium: "no free price: lithium quotes (Fastmarkets, SMM) are paid",
  "rare-earths": "no free price: rare-earth quotes (Asian Metal, SMM) are paid",
  antimony: "no free price: antimony quotes (Argus, Fastmarkets) are paid",
  graphite: "no free price: graphite quotes are paid",
  uranium: "no free price: uranium spot and term prices (UxC, TradeTech) are licensed, and Yahoo's uranium future answers nothing",
  boron: "no public price for borates",
  copper: "the price, curve and positioning are on the Copper row above",
};

/** The whole view from kept copies. Pure. */
export function buildShortages(k: Kept4, now: number): Pick<ShortagesView, "rows" | "limited" | "feeds" | "curveSessions"> {
  const prices = k.prices?.data?.rows ?? null;
  const d = k.drought?.data;
  const drought = d?.latest ? { date: d.latest.date.slice(0, 10), d1: d.latest.d1, monthAgoD1: d.monthAgo?.d1 ?? null } : null;
  const shock = (id: string) => shockCounts(k.shockRows?.find((r) => r.id === id), k.shockLastRun);
  let curveSessions = 0;
  const rows = COMMODITIES.map((def) => {
    const cc = curveChange(k.curveLog, def.id);
    curveSessions = Math.max(curveSessions, cc.logged);
    const parts = partsFor(def, {
      now,
      changes: prices?.find((r) => r.id === def.id)?.changes ?? null,
      curve: k.curves?.data?.[def.id] ?? null,
      curveChange: cc.change,
      curveLogged: cc.logged,
      cot: def.cftc ? (k.cot?.data?.find((c) => c.code === def.cftc) ?? null) : null,
      petroleum: (k.petroleum?.data ?? null) as Partial<Record<"crude" | "gasoline" | "distillate" | "cushing", WeeklyStat>> | null,
      daysOfSupply: k.days?.data ?? null,
      gas: k.gas?.data ?? null,
      sheets: k.wasde?.data?.sheets ?? null,
      meats: k.wasde?.data?.meats ?? null,
      wasdeDate: wasdeDay(k.wasde?.data?.month),
      drought,
      shocks: shock(def.id),
    });
    return rowFor(def.id, def.name, def.group, parts);
  });

  const pink = k.pink?.data?.series ?? [];
  const limited: ShortageRow[] = MATERIAL_IDS.map((id) => {
    const m = IMPORTANCE[id];
    const extra = MINERAL_EXTRAS[id] ?? {};
    const parts: Part[] = [reliancePart(now, { ...m, checked: IMPORTANCE_CHECKED })];
    const series = (extra.pink ?? []).map((p) => pink.find((s) => s.id === p)).filter((s): s is WorldSeries => s != null);
    parts.push(extra.pink ? monthlyPricePart(now, m.label, series) : missingPart("price", NO_PRICE[id] ?? "no free price"));
    parts.push(extra.shock ? shocksPart(now, shock(extra.shock)) : missingPart("shocks", "the headline watch has no row for this mineral yet"));
    parts.push(missingPart("inventories", "no free stock figure: exchange and industry stocks are licensed data"));
    return rowFor(`mineral:${id}`, m.label, "Critical minerals", parts);
  });
  const fert = ["urea", "dap", "potash"].map((p) => pink.find((s) => s.id === p)).filter((s): s is WorldSeries => s != null);
  limited.push(rowFor("FERT", "Fertiliser (urea, DAP, potash)", "Fertiliser", [
    monthlyPricePart(now, "fertiliser", fert),
    shocksPart(now, shock("FERT")),
    missingPart("inventories", "no free stock figure for fertiliser"),
    missingPart("curve", "no fertiliser future is read"),
  ]));

  const feeds: FeedLine[] = [
    { label: "Prices", source: "Yahoo Finance (front-month futures)", readAt: iso(k.prices?.at), asOf: null },
    { label: "Futures curves", source: "Yahoo Finance (listed contract months)", readAt: iso(k.curves?.at), asOf: null },
    { label: "Positioning", source: "CFTC Commitments of Traders", readAt: iso(k.cot?.at), asOf: k.cot?.data?.[0]?.date ?? null },
    { label: "Petroleum stocks", source: "EIA weekly", readAt: iso(k.petroleum?.at), asOf: k.petroleum?.data?.crude?.date ?? null },
    { label: "Days of supply", source: "EIA weekly", readAt: iso(k.days?.at), asOf: k.days?.data?.crude?.date ?? null },
    { label: "Gas storage", source: "EIA weekly", readAt: iso(k.gas?.at), asOf: k.gas?.data?.week ?? null },
    { label: "Crop and meat balance sheets", source: "USDA WASDE", readAt: iso(k.wasde?.at), asOf: wasdeDay(k.wasde?.data?.month) },
    { label: "Drought", source: "US Drought Monitor", readAt: iso(k.drought?.at), asOf: drought?.date ?? null },
    { label: "Headlines", source: "Supply-shock watch", readAt: k.shockLastRun, asOf: null },
    { label: "Monthly world prices", source: "World Bank Pink Sheet", readAt: iso(k.pink?.at), asOf: k.pink?.data?.latest ?? null },
    { label: "Import reliance", source: "USGS Mineral Commodity Summaries 2026", readAt: null, asOf: IMPORTANCE_CHECKED },
  ];
  return { rows: rankRows(rows), limited: rankRows(limited), feeds, curveSessions };
}

async function readKept(sql: Sql, now: number): Promise<Kept4> {
  const get = <T,>(key: string) => kvGet<Kept<T>>(sql, key).catch(() => null);
  const [prices, curves, cot, petroleum, days, gas, wasde, drought, pink, curveLog] = await Promise.all([
    get<{ rows?: PriceRow[] }>("feed:commod-prices"),
    get<Record<string, Curve>>("feed:commod-curve"),
    get<CotRead[]>("feed:commod-cftc"),
    get<Partial<Record<string, WeeklyStat>>>("feed:commod-eia-petroleum"),
    get<DaysData>(DAYS_KEY),
    get<GasStorage>("feed:commod-eia-gas"),
    get<{ sheets?: BalanceSheet[]; meats?: MeatSheet[]; month?: string }>("feed:commod-wasde"),
    get<DroughtView>("feed:sweep-usdm"),
    get<PinkView>("feed:commod-pink"),
    kvGet<CurveLog>(sql, CURVE_LOG_KEY).catch(() => null),
  ]);
  const shock = await (await import("./supply-shock.server.ts")).loadSupplyShockView(sql, now).catch(() => null);
  return { prices, curves, cot, petroleum, days, gas, wasde, drought, pink, shockRows: shock?.rows ?? null, shockLastRun: shock?.lastRun ?? null, curveLog: curveLog ?? {} };
}

export async function loadShortagesView(sqlIn?: Sql, nowMs = Date.now()): Promise<ShortagesView> {
  const sql = sqlIn ?? (await (await import("./db.ts")).getSql());
  const kept = await readKept(sql, nowMs);
  const built = buildShortages(kept, nowMs);
  const fwd = (await kvGet<ForwardStore>(sql, FORWARD_KEY).catch(() => null)) ?? { rows: [], days: [] };
  const levels = (await kvGet<LevelStore>(sql, LEVELS_KEY).catch(() => null)) ?? { last: {}, day: null, changes: [] };
  const awards = await kvGet<Kept<{ byTicker?: Record<string, unknown[]> }>>(sql, "strategic:usaspending").catch(() => null);
  return {
    at: new Date(nowMs).toISOString(),
    ...built,
    record: { registerId: REGISTER_FORWARD, firstDay: FORWARD_FIRST_DAY, days: fwd.days.length, rows: fwd.rows.length, lastDay: fwd.days[fwd.days.length - 1] ?? null },
    changes: levels.changes.slice(-12).reverse(),
    history: { registerId: shortageResults.registerId, verdict: shortageResults.verdict, headline: shortageResults.headline, scoredAt: shortageResults.scoredAt, fridays: shortageResults.counts.fridays },
    weights: PART_WEIGHTS,
    maxAge: MAX_AGE_DAYS,
    grades: await kvGet<ShortageGrades>(sql, GRADE_KEY).catch(() => null),
    minerals: mineralDepth(awards?.data ?? null, awards?.at ?? null),
  };
}

// ------------------------------------------------------------------ grading and alerts (stage C)

export const GRADE_KEY = "shortages:grade";
export const ALERTS_KEY = "shortages-alerts";
const KEEP_ALERTS = 60;
const TIGHT_LEVELS: Array<Level | null> = ["Tight", "Shortage signals"];

/** Alert events for level changes that cross the Tight line, one per market and day. Futures rows only. Pure. */
export function shortageAlerts(changes: readonly LevelChange[]): AlertEvent[] {
  const out: AlertEvent[] = [];
  for (const c of changes) {
    const def = COMMODITIES.find((d) => d.id === c.id);
    if (!def) continue;
    const into = TIGHT_LEVELS.includes(c.to) && !TIGHT_LEVELS.includes(c.from);
    const outOf = TIGHT_LEVELS.includes(c.from) && !TIGHT_LEVELS.includes(c.to);
    if (!into && !outOf) continue;
    out.push({
      id: `${c.day}|shortage-level|${c.id}|${c.to ?? "none"}`,
      day: c.day,
      kind: "shortage-level",
      symbol: def.yahoo,
      title: into ? `${c.name} supply reads ${c.to}` : `${c.name} supply no longer reads tight`,
      body: `Potential shortages on the Commodities tab moved it from ${c.from ?? "too little to say"} to ${c.to ?? "too little to say"}${c.score != null ? ` (score ${c.score.toFixed(0)} of 100)` : ""}. A description of today's stocks, curve and prices, untested as a forecast.`,
    });
  }
  return out;
}

async function gradeShortages(sql: Sql, rows: readonly ForwardRow[], day: string, nowMs: number): Promise<string> {
  const { gradeTightness, gradeProducers, nextGrades } = await import("./shortage-grade.ts");
  const { CLOSES_KEY } = await import("./supply-shock.server.ts");
  const { EVENTS_KEY } = await import("./commodity-companies.server.ts");
  const closes = (await kvGet<Record<string, Array<{ d: string; c: number }>>>(sql, CLOSES_KEY).catch(() => null)) ?? {};
  const events = (await kvGet<{ events?: ProducerEvent[] }>(sql, EVENTS_KEY).catch(() => null))?.events ?? [];
  const prev = await kvGet<ShortageGrades>(sql, GRADE_KEY).catch(() => null);
  const next = nextGrades(prev, gradeTightness(rows, closes, day), gradeProducers(events, day), new Date(nowMs).toISOString());
  await kvSet(sql, GRADE_KEY, next);
  const t = next.tightness, p = next.producers;
  return `graded: tightness ${t.state}${t.verdict ? ` (${t.verdict})` : ""}, ${t.withReturn["20"]} market-days with a 20-session return; producers ${p.state}${p.verdict ? ` (${p.verdict})` : ""}, ${p.events} events`;
}

// ------------------------------------------------------------------ the collector step

const KEEP_FORWARD_DAYS = 420;
const KEEP_CHANGES = 200;
const weekday = (day: string) => {
  const d = new Date(`${day}T00:00:00Z`).getUTCDay();
  return d >= 1 && d <= 5;
};

/** The collector step. Never throws; the note says what was read and written. */
export async function collectShortages(sql: Sql, deps: { now?: number; budgetMs?: number; fetch?: typeof fetch } = {}): Promise<string> {
  const nowMs = deps.now ?? Date.now();
  try {
    const notes: string[] = [];
    // 1. Days of supply (asks EIA only when the kept copy is over six hours old).
    if ((deps.budgetMs ?? 25_000) >= 8_000) {
      const days = await loadEiaDays({ sql, now: nowMs, fetch: deps.fetch }).catch(() => null);
      notes.push(days?.data ? `days of supply ${Object.keys(days.data).length} of 3${days.note ? " (kept copy)" : ""}` : "days of supply not read");
    } else notes.push("days of supply skipped: out of time");

    // 2. The curve log.
    const curves = await kvGet<Kept<Record<string, Curve>>>(sql, "feed:commod-curve").catch(() => null);
    const before = (await kvGet<CurveLog>(sql, CURVE_LOG_KEY).catch(() => null)) ?? {};
    const after = addCurveDay(before, curves?.data ?? null);
    if (JSON.stringify(after) !== JSON.stringify(before)) await kvSet(sql, CURVE_LOG_KEY, after);
    notes.push(`curve log ${Object.keys(after).length} sessions`);

    // 3 and 4. The score as shown now.
    const built = buildShortages(await readKept(sql, nowMs), nowMs);
    const all = [...built.rows, ...built.limited];
    const day = new Date(nowMs).toISOString().slice(0, 10);

    const levels = (await kvGet<LevelStore>(sql, LEVELS_KEY).catch(() => null)) ?? { last: {}, day: null, changes: [] };
    const changed = Object.keys(levels.last).length ? levelChanges(Object.entries(levels.last).map(([id, level]) => ({ id, level })), all, day) : [];
    const last = Object.fromEntries(all.map((r) => [r.id, r.level]));
    if (changed.length || JSON.stringify(last) !== JSON.stringify(levels.last)) await kvSet(sql, LEVELS_KEY, { last, day, changes: [...levels.changes, ...changed].slice(-KEEP_CHANGES) } satisfies LevelStore);
    if (changed.length) notes.push(`${changed.length} level change${changed.length === 1 ? "" : "s"}`);

    let fwd = (await kvGet<ForwardStore>(sql, FORWARD_KEY).catch(() => null)) ?? { rows: [], days: [] };
    if (day >= FORWARD_FIRST_DAY && weekday(day) && new Date(nowMs).getUTCHours() >= FORWARD_HOUR_UTC && !fwd.days.includes(day)) {
      const keepFrom = new Date(nowMs - KEEP_FORWARD_DAYS * DAY).toISOString().slice(0, 10);
      const rows = [...fwd.rows, ...forwardRows(day, built.rows, nowMs)].filter((r) => r.day >= keepFrom);
      fwd = { rows, days: [...fwd.days, day].filter((x) => x >= keepFrom) };
      await kvSet(sql, FORWARD_KEY, fwd satisfies ForwardStore);
      notes.push(`forward record written for ${day} (${built.rows.length} markets)`);
    }
    // 5. The producers' events of register 2026-12-12-shortage-producers-forward, from the forward record just
    // written and the kept closes (stage B; kept copies only).
    notes.push(await (await import("./commodity-companies.server.ts")).collectCompanies(sql, fwd.rows));

    // 6. Grading of both forward records (stage C): from the kept rows, closes and events only; a judged record is
    // kept as first judged.
    notes.push(await gradeShortages(sql, fwd.rows, day, nowMs));

    // 7. Alerts: a market moving into Tight or above, or back below it (kind "shortage-level", off in browsers until
    // switched on: the level is untested).
    if (changed.length) {
      const fresh = shortageAlerts(changed);
      if (fresh.length) {
        const kept = (await kvGet<{ events?: AlertEvent[] }>(sql, ALERTS_KEY).catch(() => null))?.events ?? [];
        const ids = new Set(kept.map((e) => e.id));
        await kvSet(sql, ALERTS_KEY, { at: new Date(nowMs).toISOString(), events: [...kept, ...fresh.filter((e) => !ids.has(e.id))].slice(-KEEP_ALERTS) });
        notes.push(`${fresh.length} alert${fresh.length === 1 ? "" : "s"}`);
      }
    }
    const levelled = built.rows.filter((r) => r.level != null);
    const tight = levelled.filter((r) => r.level === "Tight" || r.level === "Shortage signals").length;
    return `shortages: ${levelled.length} of ${built.rows.length} markets scored, ${tight} tight or above; ${notes.join("; ")}`;
  } catch (e) {
    return `shortages failed: ${e instanceof Error ? e.message : "unknown"}`;
  }
}
