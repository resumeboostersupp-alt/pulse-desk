// Tests for the "Under $10" context (cheap-context.ts, cheap-context.server.ts). Fixtures only: the Yahoo chart is
// cut down from one live answer (2026-12-05); the SEC and FINRA shapes are hand-written from their documentation.
// Every outside read goes through a fake fetch or a fake dependency; nothing here touches a network.
import { closeAfter } from "./test-pglite.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  contextLines,
  contextRow,
  digestConcern,
  digestShares,
  digestSubmissions,
  dilutionWord,
  listMoves,
  moveWords,
  NO_FILTERS,
  optionsLean,
  optionsOn,
  parseChart,
  passes,
  runningFlags,
  sortRows,
  usd,
  pct,
  type ContextRow,
  type FactsLike,
  type Filterable,
  type OptionsDay,
} from "./cheap-context.ts";
import { CONTEXT_KEY, REFUSALS_KEY, VIEW_KEY, collectCheapContext, loadCheapContext } from "./cheap-context.server.ts";
import { SecRefused } from "./outside/sec-facts.ts";

const ts = (day: string) => Date.parse(`${day}T14:30:00Z`) / 1000;
const DAYS = (() => {
  // 30 weekdays ending Friday 2026-12-04 (Thanksgiving left in; the digest does not need a calendar).
  const out: string[] = [];
  for (let d = Date.parse("2026-12-04T00:00:00Z"); out.length < 30; d -= 86400_000) {
    const w = new Date(d).getUTCDay();
    if (w !== 0 && w !== 6) out.unshift(new Date(d).toISOString().slice(0, 10));
  }
  return out;
})();

/** A chart in Yahoo's shape (as answered for WKHS on 2026-12-05), cut to 30 sessions, with the two splits it carried. */
function chart(closes: number[], vols: number[], splits = true) {
  return {
    chart: {
      result: [
        {
          meta: { currency: "USD", symbol: "WKHS", exchangeName: "NCM", fullExchangeName: "NasdaqCM", instrumentType: "EQUITY", regularMarketPrice: closes[closes.length - 1] },
          timestamp: DAYS.slice(-closes.length).map(ts),
          events: splits
            ? { splits: { "1742218200": { date: 1742218200, numerator: 8.0, denominator: 100.0, splitRatio: "8:100" }, "1765204200": { date: 1765204200, numerator: 1.0, denominator: 12.0, splitRatio: "1:12" } } }
            : undefined,
          indicators: { quote: [{ close: closes, volume: vols }] },
        },
      ],
      error: null,
    },
  };
}

test("the chart digest: venue, 52-week range from closes, dollar volume, volume trend, reverse splits", () => {
  const closes = DAYS.map((_, i) => 2 + i * 0.1);
  const vols = DAYS.map((_, i) => (i >= 25 ? 2_000_000 : 1_000_000));
  const c = parseChart(chart(closes, vols))!;
  assert.equal(c.venue, "Nasdaq Capital Market");
  assert.equal(c.lastDay, "2026-12-04");
  assert.equal(c.high52, closes[29]);
  assert.equal(c.low52, 2);
  assert.ok(Math.abs(c.volumeTrend! - 2) < 1e-9, "the last 5 sessions traded twice the 20 before");
  assert.equal(c.splits.length, 2);
  assert.deepEqual(c.splits.map((s) => s.reverse), [true, true]);
  assert.equal(c.splits[1].day, "2025-12-08");
  // A null close is skipped, not read as zero.
  const holes = parseChart(chart([3, null as unknown as number, 3.3], [1, 1, 1], false))!;
  assert.equal(holes.bars, 2);
  assert.equal(holes.dollarVolume20, null, "under 20 sessions: no average, not a made-up one");
  assert.equal(parseChart({ chart: { result: [] } }), null);
  assert.equal(parseChart("<html>"), null);
});

const SUBMISSIONS = {
  cik: "0001425287",
  name: "Example Motors Inc",
  tickers: ["EXMO"],
  exchanges: ["Nasdaq"],
  filings: {
    recent: {
      accessionNumber: ["0001425287-26-000101", "0001425287-26-000100", "0001425287-26-000099", "0001425287-26-000098", "0001425287-26-000097", "0001425287-25-000050", "0001425287-26-000090"],
      filingDate: ["2026-12-01", "2026-11-20", "2026-11-02", "2026-10-15", "2026-09-01", "2025-06-01", "2026-11-25"],
      form: ["8-K", "424B5", "8-K", "S-3", "4", "8-K", "4"],
      items: ["2.02,9.01", "", "3.01,9.01", "", "", "3.01", ""],
      primaryDocument: ["a.htm", "b.htm", "c.htm", "d.htm", "xslF345X05/f.xml", "e.htm", "xslF345X05/g.xml"],
    },
  },
};

test("the filing list digest: listing notices, offerings, 8-Ks and Form 4s by date", () => {
  const d = digestSubmissions(SUBMISSIONS, "2026-12-05")!;
  assert.equal(d.exchange, "Nasdaq");
  assert.equal(d.eightK90, 2);
  assert.deepEqual(d.lastEightK?.items, ["2.02", "9.01"]);
  assert.equal(d.listingNotice?.date, "2026-11-02", "the 2025 notice is over a year old and does not count");
  assert.equal(d.offerings365, 2);
  assert.deepEqual(d.offerings.map((o) => o.form), ["424B5", "S-3"]);
  assert.equal(d.offerings[0].url, "https://www.sec.gov/Archives/edgar/data/1425287/000142528726000100/0001425287-26-000100-index.htm");
  assert.equal(d.form4s91, 1, "the September Form 4 is 95 days old");
  assert.equal(digestSubmissions({ filings: {} }, "2026-12-05"), null);
});

const facts = (shares: Array<[string, number]>, ocf: number | null, cash: number | null): FactsLike => ({
  quarters: shares.map(([end, v], i) => ({ end, sharesOutstanding: v, operatingCashFlow: i === shares.length - 1 ? ocf : -1, cash })),
  shares: null,
  latest: { end: shares[shares.length - 1][0], cash },
});

test("shares and cash: growth over about a year, a halving read as a reverse split, runway at the last quarter's use", () => {
  const grew = digestShares(facts([["2025-09-30", 50e6], ["2025-12-31", 55e6], ["2026-03-31", 60e6], ["2026-09-30", 80e6]], -4e6, 10e6))!;
  assert.equal(grew.yearAgoAsOf, "2025-09-30");
  assert.ok(Math.abs(grew.growth! - 0.6) < 1e-9);
  assert.equal(grew.runwayQuarters, 2.5);
  assert.equal(grew.burn, 4e6);
  const halved = digestShares(facts([["2025-09-30", 120e6], ["2026-09-30", 10e6]], 2e6, 5e6))!;
  assert.equal(halved.growth, null);
  assert.equal(halved.shrankByHalf, true);
  assert.equal(halved.noBurn, true);
  assert.equal(halved.runwayQuarters, null);
  assert.equal(digestShares(null), null);
  const lone = digestShares(facts([["2026-09-30", 10e6]], null, null))!;
  assert.equal(lone.growth, null, "no count a year earlier: no growth figure");
});

test("going-concern search: only the company's own filings count, newest first", () => {
  const json = {
    hits: {
      total: { value: 3 },
      hits: [
        { _source: { adsh: "0001425287-26-000080", file_date: "2026-08-10", ciks: ["0001425287"] } },
        { _source: { adsh: "0001425287-26-000080", file_date: "2026-08-10", ciks: ["0001425287"] } },
        { _source: { adsh: "0001425287-26-000010", file_date: "2026-03-01", ciks: ["0001425287"] } },
        { _source: { adsh: "0009999999-26-000001", file_date: "2026-09-01", ciks: ["0009999999"] } },
      ],
    },
  };
  const c = digestConcern(json, "0001425287", "2026-12-05")!;
  assert.equal(c.hits, 2);
  assert.equal(c.newest?.date, "2026-08-10");
  assert.equal(digestConcern({ nope: 1 }, "1", "2026-12-05"), null);
});

test("list movement: place the session before, new entries, sessions in a row", () => {
  const sessions = ["2026-12-02", "2026-12-03", "2026-12-04"];
  const flags = [
    { arm: "A" as const, symbol: "AAA", day: "2026-12-02", rank: 1 },
    { arm: "A" as const, symbol: "AAA", day: "2026-12-03", rank: 3 },
    { arm: "A" as const, symbol: "AAA", day: "2026-12-04", rank: 1 },
    { arm: "A" as const, symbol: "BBB", day: "2026-12-02", rank: 2 },
    { arm: "A" as const, symbol: "BBB", day: "2026-12-04", rank: 2 },
    { arm: "B" as const, symbol: "AAA", day: "2026-12-04", rank: 5 },
  ];
  const { day, prevDay, moves } = listMoves(flags, sessions);
  assert.equal(day, "2026-12-04");
  assert.equal(prevDay, "2026-12-03");
  const a = moves.find((m) => m.arm === "A" && m.symbol === "AAA")!;
  assert.deepEqual([a.prevRank, a.streak], [3, 3]);
  assert.deepEqual(moveWords(a), { text: "up 2", tone: "up" });
  const b = moves.find((m) => m.symbol === "BBB")!;
  assert.deepEqual([b.prevRank, b.streak], [null, 1], "a gap session breaks the run");
  assert.equal(moveWords(b).text, "new");
  assert.equal(moves.find((m) => m.arm === "B")!.streak, 1);
  assert.deepEqual(listMoves([], []), { day: null, prevDay: null, moves: [] });
});

test("running flags: return so far, best and worst, sessions left, gaps, and no return across a split", () => {
  const f = [
    { arm: "A" as const, symbol: "UP", name: "Up Co", day: "2026-11-30", close: 2 },
    { arm: "B" as const, symbol: "SPL", name: "Split Co", day: "2026-11-30", close: 4 },
    { arm: "A" as const, symbol: "OLD", name: "Old Co", day: "2026-10-01", close: 5 },
  ];
  const paths = {
    UP: [["2026-12-01", 2.4], ["2026-12-02", 2.8], ["2026-12-04", 2.2]] as Array<[string, number]>,
    SPL: [["2026-12-01", 4.1], ["2026-12-02", 40]] as Array<[string, number]>,
  };
  const out = runningFlags(f, "2026-12-04", paths, { SPL: [] });
  assert.equal(out.length, 2, "a flag past its 20 sessions is not running");
  const up = out.find((r) => r.symbol === "UP")!;
  assert.equal(up.elapsed, 4);
  assert.equal(up.left, 16);
  assert.ok(Math.abs(up.ret! - 0.1) < 1e-9);
  assert.ok(Math.abs(up.best! - 0.4) < 1e-9);
  assert.ok(Math.abs(up.worst! - 0.1) < 1e-9);
  assert.equal(up.missing, 1, "12-03 has no stored close");
  const spl = out.find((r) => r.symbol === "SPL")!;
  assert.equal(spl.broken, true);
  assert.equal(spl.ret, null);
  assert.equal(spl.best, null);
});

const optDays = (vals: Array<[number, number] | undefined>): OptionsDay[] => vals.map((v, i): OptionsDay => ({ day: DAYS[i], v: v ? { X: v } : {} }));

test("options: unusual on a day against the stock's own prior days; the lean on the newest day", () => {
  const days = optDays([...Array(12).fill([100, 100]), [3000, 500]]);
  const o = optionsOn("X", DAYS[12], days)!;
  assert.equal(o.unusual, true);
  assert.equal(o.contracts, 3500);
  assert.ok(Math.abs(o.multiple! - 17.5) < 1e-9);
  const thin = optionsOn("X", DAYS[3], days)!;
  assert.equal(thin.unusual, false, "too few prior sessions");
  assert.equal(optionsOn("X", "2020-01-01", days), null);
  assert.equal(optionsLean("X", days)!.lean, "calls");
  assert.equal(optionsLean("X", optDays([[10, 20]]))!.lean, "thin");
  assert.equal(optionsLean("X", optDays([[400, 600]]))!.lean, "even");
  assert.equal(optionsLean("X", optDays([[100, 900]]))!.lean, "puts");
  assert.equal(optionsLean("Y", days), null);
});

const row = (over: Partial<ContextRow>): ContextRow => ({
  ...contextRow("X", undefined, null, null, null, "2026-12-05"),
  ...over,
});

test("filters and sorting: a row with no figure for an active filter is left out; missing figures sort last", () => {
  const rows: Filterable[] = [
    { symbol: "A", price: 1.5, ret: 0.1, rank: 2, lists: 1, ctx: row({ sector: "Health Care", shortShare: 0.6, volumeTrend: 1.4, dilution: "seen", lean: { day: "d", calls: 9, puts: 1, callShare: 0.9, lean: "calls" } }) },
    { symbol: "B", price: 6, ret: -0.2, rank: 1, lists: 2, ctx: row({ sector: "Technology", shortShare: 0.3, volumeTrend: 0.7, dilution: "none seen" }) },
    { symbol: "C", price: 4, ret: null, rank: null, lists: 0, ctx: null },
  ];
  const pick = (f: Partial<typeof NO_FILTERS>) => rows.filter((r) => passes(r, { ...NO_FILTERS, ...f })).map((r) => r.symbol);
  assert.deepEqual(pick({}), ["A", "B", "C"]);
  assert.deepEqual(pick({ band: "1-3" }), ["A"]);
  assert.deepEqual(pick({ band: "5-10" }), ["B"]);
  assert.deepEqual(pick({ sector: "Technology" }), ["B"]);
  assert.deepEqual(pick({ flag: "either" }), ["A", "B"]);
  assert.deepEqual(pick({ flag: "both" }), ["B"]);
  assert.deepEqual(pick({ volume: "rising" }), ["A"]);
  assert.deepEqual(pick({ volume: "falling" }), ["B"]);
  assert.deepEqual(pick({ dilution: "seen" }), ["A"]);
  assert.deepEqual(pick({ short: "high" }), ["A"]);
  assert.deepEqual(pick({ lean: "calls" }), ["A"]);
  assert.deepEqual(sortRows(rows, "rank").map((r) => r.symbol), ["B", "A", "C"]);
  assert.deepEqual(sortRows(rows, "change").map((r) => r.symbol), ["A", "B", "C"]);
  assert.deepEqual(sortRows(rows, "short").map((r) => r.symbol), ["A", "B", "C"]);
});

test("words: dashes for missing figures, never NaN or undefined", () => {
  assert.equal(usd(null), "–");
  assert.equal(usd(NaN), "–");
  assert.equal(usd(2_500_000), "$2.5M");
  assert.equal(pct(undefined), "–");
  assert.equal(pct(0.123), "+12%");
  const empty = contextRow("ZZZ", undefined, null, null, null, "2026-12-05");
  assert.deepEqual(contextLines(empty, "2026-12-05"), []);
  assert.equal(empty.dilution, null);
  const c = parseChart(chart(DAYS.map(() => 3), DAYS.map(() => 1e6)))!;
  const full = contextRow(
    "EXMO",
    { chart: { at: 1, data: c }, filings: { at: 1, data: digestSubmissions(SUBMISSIONS, "2026-12-05") }, shares: { at: 1, data: digestShares(facts([["2025-09-30", 50e6], ["2026-09-30", 80e6]], -4e6, 10e6)) }, concern: { at: 1, data: { hits: 1, newest: { date: "2026-08-10", url: null }, from: "2025-09-05", to: "2026-12-05" } }, insider: { at: 1, data: { buys: 2, buyDollars: 50_000, buyShares: 10_000, sells: 0, sellDollars: 0, read: 5, listed: 5 } } },
    { day: "2026-12-04", shares: { EXMO: 0.55 } },
    { sector: "Industrials", industry: "Autos", capM: 120 },
    null,
    "2026-12-05",
  );
  assert.equal(full.marketCap, 80e6 * 3);
  assert.equal(full.marketCapBasis, "shares × close");
  assert.equal(full.shortShare, 0.55);
  assert.equal(full.dilution, "seen");
  assert.equal(full.reverseSplit?.day, "2025-12-08");
  const lines = contextLines(full, "2026-12-05");
  assert.ok(lines.length >= 6);
  for (const l of lines) assert.ok(!/NaN|undefined|null/.test(l), l);
  assert.equal(dilutionWord(null, null), null);
});

// ------------------------------------------------------------------ server: collector step and loader, on PGLite

async function memory() {
  const { PGlite } = await import("@electric-sql/pglite");
  const pg = closeAfter(new PGlite());
  await pg.exec(`
    create table kv (key text primary key, value jsonb not null, at timestamptz not null default now());
    create table estimates (id bigserial primary key, kind text not null, subject text not null, slot text not null, made_at timestamptz not null default now(),
      due_at timestamptz not null, quoted double precision, detail jsonb not null, graded_at timestamptz, hit boolean, outcome jsonb, unique (kind, subject, slot));`);
  const sql = (async (strings: TemplateStringsArray, ...values: unknown[]) => {
    let text = strings[0];
    values.forEach((_, i) => (text += "$" + (i + 1) + strings[i + 1]));
    return (await pg.query(text, values)).rows;
  }) as never as (s: TemplateStringsArray, ...v: unknown[]) => Promise<Array<Record<string, unknown>>>;
  return { sql, pg };
}

const NOW = Date.parse("2026-12-05T15:00:00Z"); // Saturday: the newest closed session is Friday 2026-12-04.

async function seed(sql: Awaited<ReturnType<typeof memory>>["sql"]) {
  const put = (kind: string, subject: string, slot: string, detail: unknown) =>
    sql`insert into estimates (kind, subject, slot, due_at, detail) values (${kind}, ${subject}, ${slot}, now(), ${JSON.stringify(detail)}::jsonb)`;
  const bases: Record<string, Array<[string, number]>> = {
    "2026-12-02": [["AAA", 2], ["BBB", 5], ["CCC", 8]],
    "2026-12-03": [["AAA", 2.4], ["BBB", 5.1], ["CCC", 8]],
    "2026-12-04": [["AAA", 2.7], ["BBB", 4.5], ["CCC", 8]],
  };
  for (const [day, members] of Object.entries(bases)) await put("cheap-base", "group", day, { day, members, counted: { A: [], B: [] } });
  const flag = (sym: string, close: number, rank: number) => ({ close, rank, name: `${sym} Inc`, ret20: 0.1, volumeMultiple: 2 });
  await put("cheap-a", "AAA", "2026-12-02", flag("AAA", 2, 1));
  await put("cheap-a", "AAA", "2026-12-03", flag("AAA", 2.4, 2));
  await put("cheap-a", "AAA", "2026-12-04", flag("AAA", 2.7, 1));
  await put("cheap-a", "BBB", "2026-12-04", flag("BBB", 4.5, 2));
  await put("cheap-b", "CCC", "2026-12-04", flag("CCC", 8, 1));
  // Twelve stored OCC days: AAA ordinary until the 4th, then ten times its usual.
  for (let i = 0; i < 12; i++) {
    const day = DAYS[DAYS.length - 12 + i];
    await put("options-day", "occ", day, { day, v: { AAA: i === 11 ? [9000, 1000] : [500, 500], ZZZ: [1, 1] }, rows: 2, adjustedRows: 0, fetchedAt: "x" });
  }
}

/** A fake fetch for Yahoo and FINRA that records what was asked. */
function fakeFetch(asked: string[], over: (url: string) => Response | null = () => null) {
  return (async (input: string | URL) => {
    const url = String(input);
    asked.push(url);
    const o = over(url);
    if (o) return o;
    if (url.includes("cdn.finra.org")) return new Response("Date|Symbol|ShortVolume|ShortExemptVolume|TotalVolume|Market\n20261204|AAA|600|0|1000|B,Q,N\n20261204|BBB|100|0|1000|B,Q,N\n20261204|QQQ|1|0|2|Q\n3\n", { status: 200, headers: { "content-type": "text/plain" } });
    if (url.includes("finance.yahoo.com")) return new Response(JSON.stringify(chart(DAYS.map(() => 3), DAYS.map(() => 1e6))), { status: 200, headers: { "content-type": "application/json" } });
    return new Response("nope", { status: 500 });
  }) as typeof fetch;
}

function secFakes(calls: string[]) {
  return {
    tickers: async () => {
      calls.push("tickers");
      return { AAA: "0001425287", BBB: "0000000002" };
    },
    submissions: async (cik: string) => {
      calls.push(`submissions ${cik}`);
      return SUBMISSIONS;
    },
    factsJson: async (cik: string) => {
      calls.push(`facts ${cik}`);
      return { entityName: "X", facts: { dei: { EntityCommonStockSharesOutstanding: { units: { shares: [{ end: "2026-10-25", val: 10e6, form: "10-Q", filed: "2026-11-01" }] } } }, "us-gaap": {} } };
    },
    form4: async () => {
      calls.push("form4");
      return null;
    },
    concern: async (url: string) => {
      calls.push(`concern ${url.includes("ciks=0001425287") || url.includes("ciks=0000000002") ? "own" : "other"}`);
      return { hits: { total: { value: 0 }, hits: [] } };
    },
    pace: async () => undefined,
  };
}

test("the collector step: FINRA once, charts once a day, the SEC within its limits; the loader reads the store only", async () => {
  const { sql } = await memory();
  await seed(sql);
  const asked: string[] = [];
  const calls: string[] = [];
  const note = await collectCheapContext(sql as never, NOW + 25_000, NOW, { sql: sql as never, fetch: fakeFetch(asked), ...secFakes(calls), clock: () => NOW });
  assert.match(note, /FINRA 2026-12-04: 2 stocks/);
  assert.match(note, /3 charts read/);
  assert.equal(asked.filter((u) => u.includes("cdn.finra.org")).length, 1);
  assert.ok(asked.every((u) => !u.includes("finra") || u.endsWith("CNMSshvol20261204.txt")));
  assert.ok(calls.includes("submissions 0001425287"));
  assert.equal(calls.filter((c) => c === "submissions 0001425287").length, 1, "the insider reader is handed the list already read");
  assert.ok(calls.some((c) => c === "concern own"));
  const kept = (await sql`select value from kv where key = ${CONTEXT_KEY}`)[0].value as { symbols: Record<string, { filings?: { data: unknown }; cik?: string | null }>; finra: { shares: Record<string, number> } };
  assert.equal(kept.finra.shares.AAA, 0.6);
  assert.ok(kept.symbols.AAA.filings?.data);
  assert.equal(kept.symbols.CCC.cik, null, "a ticker the SEC's list does not hold is recorded, not asked again and again");

  // A second run the same day asks nothing new.
  const before = asked.length;
  const callsBefore = calls.length;
  await collectCheapContext(sql as never, NOW + 60_000 + 25_000, NOW + 60_000, { sql: sql as never, fetch: fakeFetch(asked), ...secFakes(calls), clock: () => NOW + 60_000 });
  assert.equal(asked.length, before);
  assert.equal(calls.length, callsBefore);

  const view = await loadCheapContext(NOW + 120_000, { sql: sql as never, finraWeeks: async () => ({}) });
  assert.equal(view.day, "2026-12-04");
  assert.equal(view.prevDay, "2026-12-03");
  const a = view.moves.find((m) => m.arm === "A" && m.symbol === "AAA")!;
  assert.deepEqual([a.rank, a.prevRank, a.streak], [1, 2, 3]);
  assert.equal(view.moves.find((m) => m.symbol === "BBB")!.prevRank, null);
  assert.equal(view.rows.AAA.shortShare, 0.6);
  assert.equal(view.rows.AAA.lean?.lean, "calls");
  assert.equal(view.rows.AAA.exchange, "Nasdaq Capital Market");
  assert.equal(view.rows.AAA.filings?.listingNotice?.date, "2026-11-02");
  const r2 = view.running.find((r) => r.symbol === "AAA" && r.day === "2026-12-02")!;
  assert.ok(Math.abs(r2.ret! - 0.35) < 1e-9, "2.7 against the 2.00 flag close");
  assert.equal(r2.elapsed, 2);
  assert.equal(r2.left, 18);
  const today = view.running.find((r) => r.symbol === "AAA" && r.day === "2026-12-04")!;
  assert.ok(today.options, "AAA had ten times its usual option volume on its flag day");
  assert.equal(view.running.find((r) => r.symbol === "BBB")!.options, null);
  assert.equal(view.optionsDay, "2026-12-04");
  assert.equal(view.finraDay, "2026-12-04");
  // Kept: a second view with nothing changed is the stored one.
  const cachedAt = (await sql`select at::text as at from kv where key = ${VIEW_KEY}`)[0].at;
  const again = await loadCheapContext(NOW + 180_000, { sql: sql as never, finraWeeks: async () => ({}) });
  assert.deepEqual(again, view);
  assert.equal((await sql`select at::text as at from kv where key = ${VIEW_KEY}`)[0].at, cachedAt);
});

test("refusals: Yahoo and FINRA pause for a day with no other host tried; an SEC refusal pauses every SEC read", async () => {
  const { sql } = await memory();
  await seed(sql);
  const asked: string[] = [];
  const calls: string[] = [];
  const refuse = (url: string) =>
    url.includes("finance.yahoo.com") ? new Response("slow down", { status: 429 }) : url.includes("finra") ? new Response("no", { status: 451 }) : null;
  const fakes = secFakes(calls);
  const note = await collectCheapContext(sql as never, NOW + 25_000, NOW, {
    sql: sql as never,
    fetch: fakeFetch(asked, refuse),
    ...fakes,
    clock: () => NOW,
    submissions: async () => {
      throw new SecRefused(403);
    },
  });
  assert.match(note, /Yahoo refused \(429\)/);
  assert.match(note, /FINRA refused \(451\)/);
  assert.match(note, /SEC refused \(403\)/);
  const yahooAsks = asked.filter((u) => u.includes("yahoo")).length;
  assert.ok(yahooAsks <= 4, "the first batch only");
  const refusals = (await sql`select value from kv where key = ${REFUSALS_KEY}`)[0].value as Record<string, { status: number }>;
  assert.equal(refusals["query1.finance.yahoo.com"].status, 429);
  assert.equal(refusals["cdn.finra.org"].status, 451);
  assert.equal(((await sql`select value from kv where key = 'sec-refusal'`)[0].value as { status: number }).status, 403);
  // Two hours later: nothing is asked of any of them.
  const later = await collectCheapContext(sql as never, NOW + 2 * 3600_000 + 25_000, NOW + 2 * 3600_000, { sql: sql as never, fetch: fakeFetch(asked), ...secFakes(calls), clock: () => NOW + 2 * 3600_000 });
  assert.equal(asked.length, yahooAsks + 1);
  assert.match(later, /Yahoo paused/);
  assert.match(later, /SEC paused/);
  assert.ok(!calls.some((c) => c.startsWith("submissions")));
});

test("audit33: a refused filing list waits a week and the next company is read; a refused search waits too; a limit sets nothing aside", async () => {
  const { sql } = await memory();
  await seed(sql);
  const lists: string[] = [], searches: string[] = [], at = (h: number) => NOW + h * 3600_000;
  const run = (h: number, list: number | null, search: number | null = null) => {
    const calls: string[] = [], fakes = secFakes(calls);
    return collectCheapContext(sql as never, at(h) + 25_000, at(h), {
      sql: sql as never, fetch: fakeFetch([]), ...fakes, clock: () => at(h),
      submissions: async (cik: string) => { lists.push(cik); if (list && cik === "0001425287") throw new SecRefused(list); return SUBMISSIONS; },
      concern: async (url: string) => { searches.push(url); if (search) throw new SecRefused(search); return { hits: { total: { value: 0 }, hits: [] } }; },
    });
  };
  assert.match(await run(0, 429), /SEC refused \(429\)/);
  assert.match(await run(25, 403), /SEC refused \(403\)/);
  assert.deepEqual(lists, ["0001425287", "0001425287"], "after a limit the same company is asked again");
  assert.match(await run(50, 403, 403), /SEC refused \(403\)/);
  assert.deepEqual(lists.slice(2), ["0000000002"], "the refused list is passed over, the next company read");
  const kept = (await sql`select value from kv where key = ${CONTEXT_KEY}`)[0].value as { symbols: Record<string, { refused?: { list?: number; search?: number }; filings?: unknown; concern?: unknown }> };
  assert.deepEqual([kept.symbols.AAA.refused, kept.symbols.AAA.filings, kept.symbols.BBB.refused, kept.symbols.BBB.concern], [{ list: at(25) }, undefined, { search: at(50) }, undefined]);
  await run(75, null);
  assert.equal(searches.length, 1, "the refused search is not asked again the next day");
  assert.equal(lists.filter((c) => c === "0001425287").length, 2);
  await run(25 + 7 * 24 + 1, null);
  assert.equal(lists.filter((c) => c === "0001425287").length, 3, "asked again after a week");
});

test("the cheap writer's own Yahoo refusal stops the context charts too; FINRA's 403 is a file not posted yet", async () => {
  const { sql } = await memory();
  await seed(sql);
  await sql`insert into kv (key, value) values ('cheap-refusal', ${JSON.stringify({ host: "query1.finance.yahoo.com", status: 403, at: new Date(NOW - 3600_000).toISOString() })}::jsonb)`;
  const asked: string[] = [];
  const note = await collectCheapContext(sql as never, NOW + 25_000, NOW, { sql: sql as never, fetch: fakeFetch(asked, (u) => (u.includes("finra") ? new Response("", { status: 403 }) : null)), clock: () => NOW });
  assert.ok(!asked.some((u) => u.includes("yahoo")));
  assert.match(note, /not posted yet/);
  assert.match(note, /SEC not asked/);
  const refusals = (await sql`select value from kv where key = ${REFUSALS_KEY}`)[0].value as Record<string, unknown>;
  assert.equal(refusals["cdn.finra.org"], undefined);
});
