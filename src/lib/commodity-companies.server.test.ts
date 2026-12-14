// Who has moved with each commodity: the closes feed, the producers' event record and the page views, against an
// in-memory Postgres with every migration applied and a fake Yahoo. No network.
//   node --experimental-strip-types --test src/lib/commodity-companies.server.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { migratedDb } from "./test-pglite.ts";
import {
  EVENTS_KEY, SENS_KEY, buildGroups, buildSensData, collectCompanies, emptyEvents, loadCommoditySensitivity, loadCompaniesView, loadExposureView, recordedLevels, stepEvents, toDays,
  type EventStore, type SensData,
} from "./commodity-companies.server.ts";
import { COMMODITY_COMPANIES, type CompanyGroup } from "./commodity-companies-data.ts";
import { MARKET_SYMBOL, basketOf, symbolsToRead } from "./commodity-companies.ts";
import { refusedHost } from "./ingest/refused-hosts.ts";
import type { Close } from "./tab-extras.ts";
import type { Sql } from "./db.ts";
import type { Level } from "./shortages.ts";

const kv = async <T,>(sql: Sql, key: string): Promise<T | null> => {
  const [r] = await sql<{ value: unknown }>`select value from kv where key = ${key}`;
  return r ? ((typeof r.value === "string" ? JSON.parse(r.value) : r.value) as T) : null;
};
const put = (sql: Sql, key: string, value: unknown) => sql`insert into kv (key, value, at) values (${key}, ${JSON.stringify(value)}::jsonb, now()) on conflict (key) do update set value = excluded.value`;

/** Weekday session days ending 2026-12-11, oldest first. */
function sessions(n: number): string[] {
  const out: string[] = [];
  let t = Date.parse("2026-12-11T00:00:00Z");
  while (out.length < n) {
    const d = new Date(t).getUTCDay();
    if (d >= 1 && d <= 5) out.push(new Date(t).toISOString().slice(0, 10));
    t -= 86_400_000;
  }
  return out.reverse();
}
/** A seeded walk: a symbol's closes = base * exp(cumulative(load * commodity move + own noise)). */
function rng(seed: number) {
  let s = seed >>> 0;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32 - 0.5) / 25;
}
function closesFor(days: string[], driver: number[], load: number, seed: number): Close[] {
  const r = rng(seed);
  let lv = Math.log(50);
  return days.map((d, i) => {
    lv += load * driver[i] + r();
    return { t: Date.parse(`${d}T14:30:00Z`), c: Math.exp(lv) };
  });
}

const DAYS = sessions(300);
const r0 = rng(7);
const OIL = DAYS.map(() => r0());
const MKT = DAYS.map(() => rng(99)() / 2);

function fakeCloses(groups: readonly CompanyGroup[]): Map<string, Close[]> {
  const m = new Map<string, Close[]>();
  let seed = 1;
  m.set(MARKET_SYMBOL, closesFor(DAYS, MKT, 1, 3));
  for (const g of groups) {
    m.set(g.series.symbol, closesFor(DAYS, OIL, 1, seed++));
    m.set(g.benchmark, closesFor(DAYS, OIL, 0.5, seed++));
    for (const l of g.links) if (!m.has(l.ticker)) m.set(l.ticker, closesFor(DAYS, OIL, l.role === "hurt" ? -0.8 : 1.2, seed++));
  }
  return m;
}

test("no host this feed reads is on the refused list", () => {
  assert.equal(refusedHost("https://query1.finance.yahoo.com/v7/finance/spark"), null);
});

test("closes by day: one per day, oldest first, nothing non-positive", () => {
  const d = toDays([{ t: Date.parse("2026-12-02T14:30:00Z"), c: 2 }, { t: Date.parse("2026-12-01T14:30:00Z"), c: 1 }, { t: Date.parse("2026-12-03T14:30:00Z"), c: 0 }]);
  assert.deepEqual(d, [{ d: "2026-12-01", c: 1 }, { d: "2026-12-02", c: 2 }]);
});

test("the figures from one read: producers moved with the series, buyers against it, the panel is 90 sessions of the test's symbols", () => {
  const data = buildSensData(fakeCloses(COMMODITY_COMPANIES));
  assert.equal(data.asked, symbolsToRead().length);
  assert.equal(data.answered, data.asked);
  assert.deepEqual(data.missing, []);
  const xom = data.sens.crude.XOM;
  assert.ok(xom.long && xom.long.n === 250 && xom.long.corr > 0.5, `XOM corr ${xom.long?.corr}`);
  assert.ok(xom.short && xom.short.n === 60);
  assert.ok(data.sens.crude.DAL.long!.corr < -0.3, "a heavy buyer moved against it in the made-up data");
  assert.equal(data.panel.days.length, 90);
  assert.equal(data.panel.days[89], "2026-12-11");
  for (const t of basketOf(COMMODITY_COMPANIES[0])) assert.equal(data.panel.by[t].length, 90);
  const missing = new Map(fakeCloses(COMMODITY_COMPANIES));
  missing.delete("XOM");
  const less = buildSensData(missing);
  assert.ok(less.missing.includes("XOM"));
  assert.equal(less.sens.crude.XOM.long, null);
});

test("the feed reads Yahoo's spark twenty symbols a request and keeps the figures", async () => {
  const sql = await migratedDb();
  const all = fakeCloses(COMMODITY_COMPANIES);
  const asked: string[] = [];
  const fetchFake = (async (url: string | URL) => {
    const u = new URL(String(url));
    asked.push(u.host);
    const syms = (u.searchParams.get("symbols") ?? "").split(",");
    assert.ok(syms.length <= 20);
    const result = syms.map((s) => ({ symbol: s, response: [{ timestamp: (all.get(s) ?? []).map((x) => x.t / 1000), indicators: { quote: [{ close: (all.get(s) ?? []).map((x) => x.c) }] } }] }));
    return new Response(JSON.stringify({ spark: { result } }), { status: 200, headers: { "content-type": "application/json" } });
  }) as typeof fetch;
  const v = await loadCommoditySensitivity({ sql, fetch: fetchFake, now: Date.parse("2026-12-12T23:00:00Z") });
  assert.ok(v.data, v.note ?? "no data");
  assert.equal(new Set(asked).size, 1);
  assert.equal(asked[0], "query1.finance.yahoo.com");
  assert.equal(asked.length, Math.ceil(symbolsToRead().length / 20));
  assert.ok(v.data!.sens.crude.XOM.long);
  const kept = await kv<{ data: SensData }>(sql, SENS_KEY);
  assert.equal(kept?.data.panel.days.length, 90);
});

const lv = (day: string, entries: Array<[string, Level | null]>) => ({ day, levels: new Map(entries) });

test("the event record: a crossing to Tight makes one event, written before any later close and filled once", () => {
  const panelDays = sessions(90);
  const g = COMMODITY_COMPANIES[0];
  const by: Record<string, Array<number | null>> = {};
  for (const t of [...basketOf(g), g.benchmark, MARKET_SYMBOL, ...g.links.filter((l) => l.role === "hurt").map((l) => l.ticker)]) by[t] = panelDays.map((_, i) => 100 + i);
  const early = panelDays[10];
  const next = panelDays[11];
  const recorded = [lv(panelDays[9], [["CL", "Tightening"], ["BZ", "Normal"]]), lv(early, [["CL", "Tight"], ["BZ", "Normal"]])];
  let s: EventStore = stepEvents(emptyEvents(), recorded.slice(0, 1), null);
  assert.equal(s.events.length, 0, "the first recorded day never makes an event");
  s = stepEvents(s, recorded, null);
  assert.equal(s.events.length, 1);
  assert.equal(s.events[0].group, "crude");
  assert.equal(s.events[0].entryDay, null, "no panel: written with no closes");
  s = stepEvents(s, recorded, { days: panelDays, by });
  assert.equal(s.events.length, 1, "a day already looked at is not looked at again");
  assert.equal(s.events[0].entryDay, next);
  assert.ok(s.events[0].exits["20"], "20 sessions on are in the panel");
  assert.ok(s.events[0].exits["60"]);
  const again = stepEvents(s, recorded, { days: panelDays, by: Object.fromEntries(Object.entries(by).map(([k, v]) => [k, v.map((x) => (x == null ? null : x * 2))])) });
  assert.deepEqual(again.events[0].entry, s.events[0].entry, "a figure once written is never rewritten");
  // A second crossing inside 90 days is skipped and the reason kept.
  const later = [...recorded, lv(panelDays[30], [["CL", "Normal"]]), lv(panelDays[31], [["CL", "Tight"]])];
  const s2 = stepEvents(s, later, null);
  assert.equal(s2.events.length, 1);
  assert.ok(s2.skipped.some((x) => x.group === "crude" && x.why === "inside the 90-day gap"));
});

test("recorded levels group the forward rows by day", () => {
  const r = recordedLevels([{ day: "2026-12-14", id: "CL", level: "Tight" }, { day: "2026-12-14", id: "NG", level: null }, { day: "2026-12-15", id: "CL", level: "Normal" }]);
  assert.equal(r.length, 2);
  assert.equal(r[0].levels.get("CL"), "Tight");
  assert.equal(r[0].levels.has("NG"), true);
});

test("the groups: each side ranked by purity times correlation, the level the highest of the group's rows", () => {
  const data = buildSensData(fakeCloses(COMMODITY_COMPANIES));
  const gs = buildGroups(data, { CL: "Tightening", BZ: "Tight" }, new Map([["XOM", { n: "Exxon", ind: "Integrated oil", capM: 500_000 }]]));
  const crude = gs.find((g) => g.id === "crude")!;
  assert.equal(crude.level, "Tight");
  assert.equal(crude.benefit.find((r) => r.ticker === "XOM")!.capM, 500_000);
  for (let i = 1; i < crude.benefit.length; i++) assert.ok(crude.benefit[i - 1].rank >= crude.benefit[i].rank);
  assert.ok(crude.hurt.length > 0 && crude.hurt.every((r) => r.role === "hurt"));
  assert.ok(crude.hurt[0].rank > 0, "a buyer that moved against it ranks above zero on its side");
  const none = buildGroups(null, {}, new Map());
  assert.ok(none.every((g) => g.level === null && [...g.benefit, ...g.hurt].every((r) => r.sens === null && r.rank < 0)));
});

test("the step and the page views from kept copies; a company page shows only listed tickers", async () => {
  const sql = await migratedDb();
  const data = buildSensData(fakeCloses(COMMODITY_COMPANIES));
  await put(sql, SENS_KEY, { at: Date.parse("2026-12-12T20:00:00Z"), data });
  await put(sql, "shortages:levels", { last: { CL: "Tight", HG: "Normal" }, day: "2026-12-12", changes: [] });
  const note = await collectCompanies(sql, [{ day: "2026-12-14", id: "CL", level: "Normal" }]);
  assert.match(note, /closes kept for \d+ of \d+ symbols; 0 producer events/);
  const store = await kv<EventStore>(sql, EVENTS_KEY);
  assert.deepEqual(store?.seen, ["2026-12-14"]);
  const v = await loadCompaniesView(sql, Date.parse("2026-12-13T12:00:00Z"));
  assert.equal(v.groups.length, COMMODITY_COMPANIES.length);
  assert.equal(v.groups.find((g) => g.id === "crude")!.level, "Tight");
  assert.equal(v.test.events, 0);
  assert.equal(v.test.tallies[0].verdict, "too few to tell");
  const xom = await loadExposureView("xom", sql);
  assert.ok(xom.items.some((x) => x.group === "crude" && x.role === "producer" && x.sens?.long));
  const none = await loadExposureView("AAPL", sql);
  assert.deepEqual(none.items, []);
  const empty = await loadCompaniesView(await migratedDb(), Date.parse("2026-12-13T12:00:00Z"));
  assert.equal(empty.answered, 0);
  assert.ok(empty.groups.every((g) => g.benefit.every((r) => r.sens == null)));
});

test("dataaudit2 W3: the series a group is measured against is never measured against itself (beta 1.00, correlation 1.00)", () => {
  const selfGroups = COMMODITY_COMPANIES.filter((g) => g.links.some((l) => l.ticker === g.series.symbol));
  assert.ok(selfGroups.length >= 1, "the list holds groups whose yardstick is also a listed company (MOS, URNM, LIT, REMX, LIN)");
  const day = (i: number) => new Date(Date.UTC(2025, 0, 1) + i * 86400_000).getTime();
  const walk = (seed: number): Close[] => {
    let c = 100;
    return Array.from({ length: 300 }, (_, i) => {
      c *= 1 + Math.sin(i * seed) * 0.01;
      return { t: day(i), c } as Close;
    });
  };
  const closes = new Map<string, Close[]>();
  for (const g of selfGroups) closes.set(g.series.symbol, walk(1.3));
  closes.set(MARKET_SYMBOL, walk(0.7));
  const data = buildSensData(closes, selfGroups);
  for (const g of selfGroups) {
    const row = data.sens[g.id][g.series.symbol];
    assert.equal(row.long, null, `${g.id}: no self-measured figure`);
    assert.equal(row.short, null);
    assert.equal(row.self, true, `${g.id}: marked as the yardstick`);
  }
});
