// The supply-shock watch's collecting, forward record and page view (pure parts in supply-shock.ts).
//
// COLLECTOR STEP "supply shock": reads headlines two ways, both existing readers:
//   - the news pipeline's stored items (news_items, last three days; no request of its own);
//   - Google News search through the site's one Google News reader (outside/google-news.server.ts, media5: shared
//     budget, cache and pause; this step's share is 14 searches a day): sixteen fixed topic queries, each at most every
//     six hours, at most three a run, one at a time, nine seconds each, inside the step's budget. A search the shared
//     budget holds back answers null and waits for its next turn. A refusal (403, 418, 429, 451, a redirect, or a web page where a feed was expected) writes the
//     host into kv "supply-shock-refusals" and this step leaves it alone for SHOCK_RETRY_DAYS (7), then asks once more: no
//     retry, no other client, header set or host.
// Every headline that names a commodity and carries a shock, relief or mixed reading is stored once per story in kv
// "supply-shock-store" (21 days of headlines; per-day counts for 130 days). The kept front-future closes of the
// Commodities tab's price feed (kv "feed:commod-prices", no request) are logged once per session date into kv
// "supply-shock-closes". kv "feed:commod-shock-news" is the source watch's heartbeat (moves when something was read).
//
// FORWARD RECORD 2026-12-07-commodity-shock-headlines-forward: after each New York day ends (from six hours after, so
// every topic had a search, to 36 hours after), one row per commodity with a front future is written to kv
// "supply-shock-forward" with that day's count, baseline and surge flag. STEP "grade supply shock" grades the rows 5
// and 20 sessions after the first close dated after the day, from the logged closes only.
//
// IMPORTS: relative ".ts" paths and a type-only Sql, so supply-shock.server.test.ts runs this file under plain Node;
// the Google News reader is loaded lazily (tests hand in their own search).
import type { Sql } from "./db.ts";
import { keepVerdict } from "./algo12/kept.server.ts";
import { parseFeed } from "./bet-media.ts";
import { NEWS_SOURCES, refusalOf } from "./news-pipeline.ts";
import {
  COUNT_START,
  RECORD_RULE,
  SHOCK_TARGETS,
  TOPIC_WINDOW_DAYS,
  addCloses,
  addCounts,
  addDaysIso,
  dueTopics,
  gradeRows,
  mergeItems,
  nyDay,
  recordRowsFor,
  recordTally,
  toItem,
  watchRows,
  type CloseLog,
  type DayCounts,
  type RecordRow,
  type RecordTally,
  type ShockGroup,
  type ShockItem,
  type WatchRow,
} from "./supply-shock.ts";
import { fmtSignedPct } from "../components/ui/format.ts";
import { pauseSample } from "./audit21/pause-sample.ts";

export const STORE_KEY = "supply-shock-store";
export const REFUSALS_KEY = "supply-shock-refusals";
/**
 * After a refusal Google News is left alone for this many days, then asked once more (feeds round 2, 2026-12-08; the
 * source watch already gave a never-ending hold one more try after a week, so this is the same rule, kept here so the
 * watch shows it as "starts again by itself" rather than an alarm). A second refusal starts a new week.
 */
export const SHOCK_RETRY_DAYS = 7;
/** Whether a refusal written at `at` (ISO) still holds Google News off. An unreadable time holds. */
export function shockHeld(at: string, nowMs: number): boolean {
  const t = Date.parse(at);
  return !Number.isFinite(t) || nowMs - t < SHOCK_RETRY_DAYS * 86_400_000;
}
export const CLOSES_KEY = "supply-shock-closes";
export const RECORD_KEY = "supply-shock-forward";
export const HEARTBEAT_KEY = "feed:commod-shock-news";
export const GOOGLE_HOST = "news.google.com";
const SEARCH_MS = 9_500;
const KEEP_ITEM_DAYS = 21;
const KEEP_COUNT_DAYS = 130;

export type Store = {
  items: ShockItem[];
  counts: DayCounts;
  /** Each topic's last search (ISO). */
  topics: Record<string, string>;
  /** Searches asked and answered per New York day (last 14 days). */
  searches: Record<string, { asked: number; answered: number }>;
  /** When headlines were first stored. */
  since: string | null;
  lastRun: string | null;
  lastNote: string | null;
};
export type Refusals = Record<string, { status: number | null; at: string; why: string; type?: string; sample?: string }>;
type RecordStore = { rows: RecordRow[]; days: string[]; missed: string[] };

const asJson = <T,>(v: unknown): T => (typeof v === "string" ? (JSON.parse(v) as T) : (v as T));
async function kvGet<T>(sql: Sql, key: string): Promise<T | null> {
  const [row] = await sql<{ value: unknown }>`select value from kv where key = ${key}`;
  return row ? asJson<T>(row.value) : null;
}
async function kvSet(sql: Sql, key: string, value: unknown): Promise<void> {
  await sql`insert into kv (key, value, at) values (${key}, ${JSON.stringify(value)}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`;
}

const emptyStore = (): Store => ({ items: [], counts: {}, topics: {}, searches: {}, since: null, lastRun: null, lastNote: null });

/** Google News search as bet-media's reader asks it; tests hand in their own. */
export type Search = (query: string, days: number) => Promise<Response | null>;
const defaultSearch: Search = async (q, days) => (await import("./bet-media.server.ts")).googleNewsSearch(q, days, { caller: "supply-shock" });

export type CollectDeps = { now?: number; budgetMs?: number; search?: Search };

const sourceName = new Map(NEWS_SOURCES.map((s) => [s.id, s.name]));

/** The pipeline's stored headlines of the last three days as shock items. */
async function pipelineItems(sql: Sql, nowMs: number): Promise<ShockItem[]> {
  const rows = await sql<{ title: string; url: string; source: string; at: string }>`select title, url, source, coalesce(published, fetched) as at from news_items where lane in ('markets', 'press', 'regulator') and fetched > ${new Date(nowMs - 3 * 86400_000).toISOString()}::timestamptz order by fetched desc limit 4000`;
  return rows.map((r) => toItem({ title: r.title, outlet: sourceName.get(r.source) ?? r.source, url: r.url, date: new Date(r.at).toISOString() }, r.source)).filter((x): x is ShockItem => x != null);
}

/** The collector step. Never throws; the note says what was read. */
export async function collectSupplyShock(sql: Sql, deps: CollectDeps = {}): Promise<string> {
  const started = Date.now();
  const nowMs = deps.now ?? started;
  const budget = Math.max(0, deps.budgetMs ?? 25_000);
  const search = deps.search ?? defaultSearch;
  try {
    const store = { ...emptyStore(), ...((await kvGet<Store>(sql, STORE_KEY)) ?? {}) };
    const refusals = (await kvGet<Refusals>(sql, REFUSALS_KEY)) ?? {};
    const today = nyDay(nowMs);
    const fresh: ShockItem[] = [];
    const notes: string[] = [];

    // 1. The news pipeline's stored items (no request).
    const pipelineRead = await pipelineItems(sql, nowMs).catch(() => null);
    const fromPipeline = pipelineRead ?? [];
    fresh.push(...fromPipeline);

    // 2. Google News topic searches, one at a time, while the budget lasts.
    let asked = 0;
    let answered = 0;
    let newRefusal: Refusals[string] | null = null;
    const held = refusals[GOOGLE_HOST] && shockHeld(refusals[GOOGLE_HOST].at, nowMs);
    if (held) notes.push(`${GOOGLE_HOST} paused since ${refusals[GOOGLE_HOST].at.slice(0, 10)} (${refusals[GOOGLE_HOST].why}); asked again ${SHOCK_RETRY_DAYS} days after`);
    else {
      const due = dueTopics(store.topics, nowMs, budget >= 12_000 ? 3 : budget >= SEARCH_MS + 1_000 ? 1 : 0);
      for (const topic of due) {
        if (Date.now() - started > budget - SEARCH_MS) break;
        // Claimed before the answer, so a failing search is not asked again for six hours.
        store.topics = { ...store.topics, [topic.id]: new Date(nowMs).toISOString() };
        asked++;
        const res = await search(topic.query, TOPIC_WINDOW_DAYS);
        if (!res) continue;
        const ct = res.headers.get("content-type");
        const text = await res.text().catch(() => "");
        const why = refusalOf(res.status, ct, text.slice(0, 600), "rss");
        if (why) {
          // audit21: the pause keeps the answer that caused it (audit21/pause-sample.ts).
          newRefusal = { status: res.status, at: new Date(nowMs).toISOString(), why, ...pauseSample(ct, text) };
          break;
        }
        if (res.status !== 200) continue;
        answered++;
        for (const raw of parseFeed(text)) {
          const it = toItem(raw, "google-news");
          if (it) fresh.push(it);
        }
      }
      if (!newRefusal && answered && refusals[GOOGLE_HOST]) {
        // The week's one more try was answered: the hold is cleared.
        const { [GOOGLE_HOST]: _cleared, ...rest } = refusals;
        await kvSet(sql, REFUSALS_KEY, rest);
        notes.push(`${GOOGLE_HOST} answered again after its pause`);
      }
      if (newRefusal) {
        await kvSet(sql, REFUSALS_KEY, { ...refusals, [GOOGLE_HOST]: newRefusal });
        notes.push(`${GOOGLE_HOST} paused (${newRefusal.why}); asked once more in ${SHOCK_RETRY_DAYS} days`);
      }
    }
    if (asked) {
      const s = store.searches[today] ?? { asked: 0, answered: 0 };
      store.searches = Object.fromEntries(Object.entries({ ...store.searches, [today]: { asked: s.asked + asked, answered: s.answered + answered } }).filter(([d]) => d >= addDaysIso(today, -13)));
    }

    // 3. Store new stories once each and count them on their publication day.
    const { items, added } = mergeItems(store.items, fresh, nowMs, KEEP_ITEM_DAYS, 3000);
    const counts = addCounts(store.counts, added);
    const oldest = addDaysIso(today, -KEEP_COUNT_DAYS);
    store.counts = Object.fromEntries(Object.entries(counts).filter(([d]) => d >= oldest));
    store.items = items;
    if (added.length && !store.since) store.since = new Date(nowMs).toISOString();

    // 4. The front-future closes the Commodities tab already keeps (no request).
    const prices = await kvGet<{ data?: { rows?: Array<{ id: string; changes?: { price?: number | null; lastAt?: number | null } }> } }>(sql, "feed:commod-prices").catch(() => null);
    const latest = (prices?.data?.rows ?? []).filter((r) => SHOCK_TARGETS.some((t) => t.id === r.id && t.yahoo)).map((r) => ({ id: r.id, price: r.changes?.price ?? null, lastAt: r.changes?.lastAt ?? null }))
      .filter((r) => typeof r.price === "number" && r.price > 0 && typeof r.lastAt === "number");
    let closesNote = "no kept prices";
    if (latest.length) {
      const log = (await kvGet<CloseLog>(sql, CLOSES_KEY)) ?? {};
      await kvSet(sql, CLOSES_KEY, addCloses(log, latest));
      closesNote = `${latest.length} closes logged`;
    }

    // 5. The forward record: yesterday (and the day before, if still inside 36 hours), once each.
    const rec = (await kvGet<RecordStore>(sql, RECORD_KEY)) ?? { rows: [], days: [], missed: [] };
    let wrote: string | null = null;
    for (const day of [addDaysIso(today, -2), addDaysIso(today, -1)]) {
      if (day < RECORD_RULE.firstDay || rec.days.includes(day)) continue;
      // The New York day ends at the next midnight there; rows are written from 6 to 36 hours after it.
      const end = Date.parse(`${addDaysIso(day, 1)}T00:00:00Z`) - nyOffsetMs(addDaysIso(day, 1));
      const since = nowMs - end;
      if (since < 6 * 3600_000) continue;
      if (since > 36 * 3600_000) {
        if (!rec.missed.includes(day)) rec.missed = [...rec.missed, day];
        continue;
      }
      rec.rows = [...rec.rows, ...recordRowsFor(store.counts, day, nowMs, COUNT_START)];
      rec.days = [...rec.days, day];
      wrote = day;
    }
    if (wrote || rec.missed.length) await kvSet(sql, RECORD_KEY, rec);

    const shocks = added.filter((i) => i.kind === "shock").length;
    const note = `supply shock: ${asked} search${asked === 1 ? "" : "es"} (${answered} answered), ${fromPipeline.length} pipeline matches, ${added.length} new headline${added.length === 1 ? "" : "s"} (${shocks} shock), ${closesNote}${wrote ? `, record wrote ${wrote}` : ""}${notes.length ? `; ${notes.join("; ")}` : ""}`;
    store.lastRun = new Date(nowMs).toISOString();
    store.lastNote = note;
    await kvSet(sql, STORE_KEY, store);
    // fresh1 (2026-12-21): the heartbeat moves on every run that read one of its sources, the news pipeline's stored
    // headlines included when none of them was about a supply shock (a quiet week is a good read, not a stopped one:
    // from 2026-12-15 it sat "6 days old, past its 2 day limit" while the pipeline answered every run). While Google
    // News is held after its refusal the copy carries pausedAt, so the feed check shows it paused with its age (never
    // asked again early, never read through another host).
    const googleHeld = held || newRefusal != null;
    if (answered || pipelineRead != null || googleHeld) {
      const prev = await kvGet<{ at?: string }>(sql, HEARTBEAT_KEY).catch(() => null);
      const at = answered || pipelineRead != null ? new Date(nowMs).toISOString() : (prev?.at ?? null);
      const why = newRefusal?.why ?? (held ? refusals[GOOGLE_HOST].why : null);
      await kvSet(sql, HEARTBEAT_KEY, { ...(at ? { at } : {}), ...(googleHeld ? { pausedAt: nowMs, status: `${GOOGLE_HOST}: ${why}` } : {}) });
    }
    return note;
  } catch (e) {
    return `supply shock failed: ${e instanceof Error ? e.message : "unknown"}`;
  }
}

/** New York's offset from UTC at noon on `day`, in ms (negative: New York is behind). */
function nyOffsetMs(day: string): number {
  const noon = Date.parse(`${day}T12:00:00Z`);
  const ny = Date.parse(new Date(noon).toLocaleString("en-US", { timeZone: "America/New_York" }) + " UTC");
  const utc = Date.parse(new Date(noon).toLocaleString("en-US", { timeZone: "UTC" }) + " UTC");
  return ny - utc;
}

/** Grades open rows from the logged closes. Store only. */
export async function gradeSupplyShock(sql: Sql, nowMs = Date.now()): Promise<string> {
  try {
    const rec = await kvGet<RecordStore>(sql, RECORD_KEY);
    if (!rec?.rows.length) return "grade supply shock: nothing written yet";
    const open = rec.rows.filter((r) => !r.done).length;
    if (!open) return `grade supply shock: nothing due (${rec.rows.length} rows)`;
    const log = (await kvGet<CloseLog>(sql, CLOSES_KEY)) ?? {};
    const graded = gradeRows(rec.rows, log, nowMs);
    await kvSet(sql, RECORD_KEY, rec);
    return `grade supply shock: ${graded} horizon grade${graded === 1 ? "" : "s"} from ${open} open rows`;
  } catch (e) {
    return `grade supply shock failed: ${e instanceof Error ? e.message : "unknown"}`;
  }
}

// ------------------------------------------------------------------ the page

/** A physical-side figure beside a group: what it is, the number, how it compares, its source and date. */
export type PhysicalLine = { label: string; value: string; compare: string; source: string; asOf: string | null; anchor: string };

export type SupplyShockView = {
  at: string;
  rows: WatchRow[];
  record: RecordTally;
  /** Days with counts since COUNT_START (the baseline needs 30). */
  collecting: { since: string; days: number; need: number };
  headlines: { stored: number; firstStored: string | null; google7d: { asked: number; answered: number }; fromPipeline: number; fromGoogle: number };
  paused: { host: string; at: string; why: string } | null;
  lastRun: string | null;
  physical: Partial<Record<ShockGroup, PhysicalLine[]>>;
};

const pct = (x: number | null | undefined, d = 1) => fmtSignedPct(x, d, "–");
const num = (x: number | null | undefined, d = 1) => (typeof x === "number" && Number.isFinite(x) ? x.toLocaleString("en-US", { maximumFractionDigits: d, minimumFractionDigits: d }) : "–");

type Kept<T> = { at?: number; data?: T | null };

/** The physical side, from feeds the site already keeps (no request): chokepoint transits, stocks, storage, drought. */
async function physicalLines(sql: Sql): Promise<SupplyShockView["physical"]> {
  const out: SupplyShockView["physical"] = {};
  type Point = { id: string; name: string; to: string; ships: number; vsYear: number | null };
  const pw = await kvGet<Kept<{ points?: Point[] }>>(sql, "feed:imf-portwatch").catch(() => null);
  const point = (id: string) => pw?.data?.points?.find((p) => p.id === id);
  const lane = (id: string): PhysicalLine | null => {
    const p = point(id);
    return p ? { label: `${p.name} transits`, value: `${num(p.ships)} ships a day`, compare: `${pct(p.vsYear)} on the year (seven days to ${p.to})`, source: "IMF PortWatch", asOf: p.to, anchor: "chokepoints" } : null;
  };
  type Weekly = { date: string; value: number; vsAvg5: number | null };
  const pet = await kvGet<Kept<Partial<Record<string, Weekly>>>>(sql, "feed:commod-eia-petroleum").catch(() => null);
  const stock = (id: string, label: string): PhysicalLine | null => {
    const s = pet?.data?.[id];
    return s ? { label, value: `${num(s.value / 1000)} M bbl`, compare: `${pct(s.vsAvg5)} against the five-year average for the week`, source: "EIA weekly", asOf: s.date, anchor: "commod-CL" } : null;
  };
  const gas = await kvGet<Kept<{ week: string; total: { value: number; vsAvg5: number | null } }>>(sql, "feed:commod-eia-gas").catch(() => null);
  const drought = await kvGet<Kept<{ latest: { date: string; d1: number }; monthAgo: { d1: number } | null }>>(sql, "feed:sweep-usdm").catch(() => null);
  const jodi = await kvGet<Kept<{ view?: { latestMonth?: string | null } }>>(sql, "feed:jodi-oil").catch(() => null);
  const crude = [lane("chokepoint6"), lane("chokepoint4"), lane("chokepoint1"), stock("crude", "US crude stocks"), stock("distillate", "US distillate stocks")].filter((x): x is PhysicalLine => x != null);
  const jm = (jodi?.data as { view?: { latestMonth?: string | null } } | null | undefined)?.view?.latestMonth;
  if (jm) crude.push({ label: "World oil stocks and output", value: `JODI, to ${jm}`, compare: "country by country on the oil card", source: "JODI-Oil", asOf: jm, anchor: "commod-CL" });
  if (crude.length) out["Crude and products"] = crude;
  const ng: PhysicalLine[] = [];
  if (gas?.data?.total) ng.push({ label: "US gas in storage", value: `${num(gas.data.total.value, 0)} Bcf`, compare: `${pct(gas.data.total.vsAvg5)} against the five-year average`, source: "EIA weekly", asOf: gas.data.week, anchor: "commod-NG" });
  const hormuz = lane("chokepoint6");
  if (hormuz) ng.push({ ...hormuz, compare: `${hormuz.compare}; Qatar's LNG passes here` });
  if (ng.length) out["Natural gas and LNG"] = ng;
  if (drought?.data?.latest) {
    const d: PhysicalLine = { label: "US area in drought (D1 or worse)", value: `${num(drought.data.latest.d1, 1)}%`, compare: drought.data.monthAgo ? `a month earlier ${num(drought.data.monthAgo.d1, 1)}%` : "", source: "US Drought Monitor", asOf: drought.data.latest.date, anchor: "weather-crops" };
    out["Grains and oilseeds"] = [d, ...[lane("chokepoint3")].filter((x): x is PhysicalLine => x != null).map((x) => ({ ...x, compare: `${x.compare}; Black Sea grain passes here` }))];
    out["Livestock and dairy"] = [d];
    out["Softs"] = [d];
  }
  const panama = lane("chokepoint2");
  if (panama) out["Metals"] = [{ ...panama, compare: `${panama.compare}; copper and ore from the Americas' west coast` }];
  return out;
}

export async function loadSupplyShockView(sqlIn?: Sql, nowMs = Date.now()): Promise<SupplyShockView> {
  const sql = sqlIn ?? (await (await import("./db.ts")).getSql());
  const store = { ...emptyStore(), ...((await kvGet<Store>(sql, STORE_KEY)) ?? {}) };
  const refusals = (await kvGet<Refusals>(sql, REFUSALS_KEY)) ?? {};
  const rec = (await kvGet<RecordStore>(sql, RECORD_KEY)) ?? { rows: [], days: [], missed: [] };
  const today = nyDay(nowMs);
  const countDays = Object.keys(store.counts).filter((d) => d >= COUNT_START && d < today).length;
  const weekFrom = addDaysIso(today, -6);
  const g7 = Object.entries(store.searches).filter(([d]) => d >= weekFrom).reduce((a, [, v]) => ({ asked: a.asked + v.asked, answered: a.answered + v.answered }), { asked: 0, answered: 0 });
  const p = refusals[GOOGLE_HOST];
  return {
    at: new Date(nowMs).toISOString(),
    rows: watchRows(store.items, store.counts, nowMs),
    record: await keepVerdict(sql, "2026-12-07-commodity-shock-headlines-forward", recordTally(rec.rows, rec.days.length, nowMs), (x) => x.verdict !== "running"),
    collecting: { since: COUNT_START, days: countDays, need: 30 },
    headlines: { stored: store.items.length, firstStored: store.since, google7d: g7, fromPipeline: store.items.filter((i) => i.via !== "google-news").length, fromGoogle: store.items.filter((i) => i.via === "google-news").length },
    paused: p && shockHeld(p.at, nowMs) ? { host: GOOGLE_HOST, at: p.at, why: p.why } : null,
    lastRun: store.lastRun,
    physical: await physicalLines(sql),
  };
}

