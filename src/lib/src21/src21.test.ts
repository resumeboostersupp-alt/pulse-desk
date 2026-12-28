// src21: the replacements for three stopped sources. No network: every fetch here is a recorder.
//   node --experimental-strip-types --test src/lib/src21/src21.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { readdirSync } from "node:fs";
import type { Sql } from "../db.ts";
import { aliasImports, DB_STUB, migratedDb } from "../test-pglite.ts";
import { CONNECTIONS, gateNote } from "../connections.ts";
import { gatedHost } from "../ingest/refused-hosts.ts";
import { hostsOf, LANES } from "../jobs/lanes.ts";
import { fromStopped, STOPPED_SOURCES, stoppedNotes } from "../outside/stopped.ts";
import { matchBeaQuestion, tableFromFred, buildBeaRead, viaFred } from "../outside/bea-releases.ts";
import { buildBankRead, lastChange } from "../outside/central-banks.ts";
import type { OutsideQuestion } from "../outside/types.ts";
import { BEA_FRED_RELEASES, beaMoments, observations, readBeaFred, releaseName, seriesHead, type BeaKept } from "./bea-fred.ts";
import { canadaBank, canadaUrl, parseCanada } from "./canada.ts";
import { frNewsItems, frNewsRows, isFrNews } from "./fr-news.ts";
import { dryBea, dryCanada, isOn, keptBeaMoments, keptCanada, setSrc21, src21Due, warmSrc21 } from "./feeds.server.ts";

aliasImports({ "@/lib/db": DB_STUB });

const here = dirname(fileURLToPath(import.meta.url));
const NOW = Date.parse("2026-12-28T18:00:00Z");
const HOUR = 3600_000;
const KEY = "TEST-FRED-KEY";
const env = { FRED_API_KEY: KEY };

const NAMES: Record<string, string> = Object.fromEntries(BEA_FRED_RELEASES.map((r) => [String(r.id), r.name]));
const HEADS: Record<string, { title: string; units: string }> = {
  A191RL1Q225SBEA: { title: "Real Gross Domestic Product", units: "Percent Change from Preceding Period" },
  PCEPI: { title: "Personal Consumption Expenditures: Chain-type Price Index", units: "Index 2017=100" },
  PCEPILFE: { title: "Personal Consumption Expenditures Excluding Food and Energy (Chain-Type Price Index)", units: "Index 2017=100" },
};
/** A FRED that answers in the documented shapes; `names` overrides what it calls a release. */
function fred(names: Record<string, string> = NAMES) {
  return (url: string): unknown => {
    const u = new URL(url);
    const p = u.searchParams;
    if (u.pathname === "/fred/release") return { releases: [{ id: Number(p.get("release_id")), name: names[p.get("release_id")!] }] };
    if (u.pathname === "/fred/release/dates") return { release_dates: [{ release_id: Number(p.get("release_id")), date: "2027-01-22" }, { release_id: Number(p.get("release_id")), date: "2026-11-25" }] };
    const id = p.get("series_id")!;
    if (u.pathname === "/fred/series") return { seriess: [{ id, ...HEADS[id], last_updated: "2026-12-23 07:51:03-06" }] };
    if (id === "A191RL1Q225SBEA") return { observations: [{ date: "2026-07-01", value: "4.3" }, { date: "2026-04-01", value: "3.8" }, { date: "2026-01-01", value: "." }] };
    return { observations: Array.from({ length: 26 }, (_, i) => ({ date: new Date(Date.UTC(2026, 9 - i, 1)).toISOString().slice(0, 10), value: (130 * 1.002 ** -i).toFixed(3) })) };
  };
}
/** The global shape of fetch over a function from address to answer; records the addresses. */
function fetcher(answer: (url: string) => unknown) {
  const asked: string[] = [];
  const f = (async (input: RequestInfo | URL) => {
    const url = String(input);
    asked.push(url);
    const a = answer(url);
    return a instanceof Response ? a : new Response(typeof a === "string" ? a : JSON.stringify(a), { status: 200 });
  }) as typeof fetch;
  return { f, asked };
}
const CSV = "FREQ,REF_AREA,TIME_PERIOD,OBS_VALUE\nD,CA,2025-10-29,2.5\nD,CA,2025-10-30,2.25\nD,CA,2026-10-28,2.25\nD,CA,2026-10-29,2.5\nD,CA,2026-12-17,2.5\nD,CA,2026-12-18,\nD,US,2026-12-18,3.9\n";
const q = (title: string, rules = "", outcomes = ["Yes", "No"]): OutsideQuestion => ({ venue: "kalshi", title, category: "Economics", closesAt: null, rules, outcomes: outcomes.map((label) => ({ label, price: null })) });

test("BEA from FRED: dates and figures are kept only under the name the API itself gives", async () => {
  const good = (await readBeaFred(async (u) => fred()(u), "2026-12-28"))!;
  assert.deepEqual(good.left, []);
  assert.deepEqual(good.days["Gross Domestic Product"], ["2027-01-22"], "past days are dropped");
  assert.equal(good.figures.gdp!.points.length, 2, "a hole is not a figure");
  assert.equal(good.figures.gdp!.updated, "2026-12-23");
  // 8:30 a.m. in New York in January is 13:30 UTC.
  assert.deepEqual(beaMoments(good)!["Gross Domestic Product"], ["2027-01-22T13:30:00.000Z"]);
  // A wrong id: the API calls 54 something else, so its dates are never asked for or shown.
  const asked: string[] = [];
  const wrong = (await readBeaFred(async (u) => (asked.push(u), fred({ ...NAMES, "54": "State Personal Income" })(u)), "2026-12-28"))!;
  assert.equal(wrong.days["Personal Income and Outlays"], undefined);
  assert.match(wrong.left[0], /release 54: FRED calls it "State Personal Income"/);
  assert.ok(!asked.some((u) => /release\/dates\?release_id=54/.test(u)));
  assert.equal(await readBeaFred(async () => null, "2026-12-28"), null, "nothing answered: a failed read, not an empty one");
  assert.equal(releaseName({}, 53), null);
  assert.equal(seriesHead([], "PCEPI"), null);
  assert.deepEqual(observations("x"), []);
  assert.equal(beaMoments({ days: {} }), null);
});

test("GDP and PCE questions read the kept FRED copy, name it, link to it, and are not dropped by the stop", async () => {
  const kept = (await readBeaFred(async (u) => fred()(u), "2026-12-28"))!;
  const gdp = matchBeaQuestion(q("US GDP growth in Q4 2026?"))!;
  const read = viaFred(gdp, buildBeaRead(gdp, tableFromFred(gdp, kept)!, NOW)!);
  assert.equal(read.value, "+4.3% in Q3 2026, after +3.8% in Q2 2026");
  assert.match(read.source, /through FRED/);
  assert.match(read.detail, /FRED last changed its copy on 2026-12-23/);
  assert.ok(!/Table 1\.1\.1|Table 2\.8\.4/.test(read.detail));
  assert.equal(read.chance, undefined);
  assert.equal(fromStopped(read), false);
  const core = matchBeaQuestion(q("Core PCE inflation in November?", "", ["Above 0.3%", "0.2%", "Below 0.2%"]))!;
  const pce = viaFred(core, buildBeaRead(core, tableFromFred(core, kept)!, NOW)!);
  assert.match(pce.value, /^\+0\.2% in October 2026/);
  assert.match(pce.detail, /PCEPILFE/);
  assert.match(pce.url, /PCEPILFE$/);
  assert.equal(tableFromFred(core, { figures: {} }), null);
});

test("Canada from the BIS: the days the rate changed, its own date, and nothing once the table is three weeks old", () => {
  const kept = parseCanada(CSV)!;
  assert.deepEqual(kept.last, { date: "2026-12-17", value: 2.5 });
  assert.equal(kept.steps.length, 3);
  const bank = canadaBank(kept, "2026-12-28")!;
  assert.deepEqual(lastChange(bank.policy), { date: "2026-10-29", from: 2.25, to: 2.5 });
  assert.equal(canadaBank(kept, "2027-01-08"), null);
  assert.equal(canadaBank(null, "2026-12-28"), null);
  assert.equal(parseCanada("<html>"), null);
  assert.equal(parseCanada("FREQ,REF_AREA,TIME_PERIOD,OBS_VALUE\nD,CA,2026-12-17,250\n"), null, "a unit fault is not a rate");
  const read = buildBankRead({ match: { bank: "boc", ecbRate: "dfr" }, data: bank, now: NOW })!;
  assert.match(read.source, /Bank for International Settlements/);
  assert.match(read.detail, /updated about weekly/);
  assert.equal(read.chance, undefined);
  assert.equal(fromStopped(read), false);
  assert.match(canadaUrl("2023-12-29"), /^https:\/\/stats\.bis\.org\//);
});

test("the switch: off asks nothing; on reads once; a refusal waits a day; the key never leaves the request", async () => {
  const sql = (await migratedDb()) as Sql;
  const net = fetcher((u) => fred()(u));
  const deps = { now: NOW, env, fetch: net.f };
  // A count read through a function: deepEqual(asked, []) would tell the type checker the list stays empty.
  const count = () => net.asked.length;
  assert.equal(await isOn(sql, "bea"), false);
  await warmSrc21(sql, "bea", deps);
  assert.equal(count(), 0);
  assert.equal(await src21Due(sql, "bea", NOW + HOUR), false, "the off marker is not renewed every half hour");
  assert.equal(await keptBeaMoments({ sql: sql as never, now: NOW }), null);

  await setSrc21(sql, "bea", true, NOW);
  assert.equal(await src21Due(sql, "bea", NOW + HOUR), true);
  await warmSrc21(sql, "bea", deps);
  assert.equal(count(), 12);
  assert.ok(net.asked.every((u) => new URL(u).hostname === "api.stlouisfed.org" && u.includes(KEY)));
  const [row] = await sql<{ value: unknown }>`select value from kv where key = 'feed:bea-fred'`;
  assert.ok(!JSON.stringify(row.value).includes(KEY));
  assert.deepEqual((await keptBeaMoments({ sql: sql as never, now: NOW }))!["Gross Domestic Product"], ["2027-01-22T13:30:00.000Z"]);
  assert.equal(await src21Due(sql, "bea", NOW + 2 * HOUR), false);
  assert.equal(await src21Due(sql, "bea", NOW + 12 * HOUR), true);

  await setSrc21(sql, "canada", true, NOW);
  const no = fetcher(() => new Response("", { status: 403 }));
  await warmSrc21(sql, "canada", { now: NOW, fetch: no.f });
  assert.equal(no.asked.length, 1);
  assert.equal(await src21Due(sql, "canada", NOW + 12 * HOUR), false);
  assert.equal(await src21Due(sql, "canada", NOW + 25 * HOUR), true);
  await warmSrc21(sql, "canada", { now: NOW + 25 * HOUR, fetch: fetcher(() => CSV).f });
  assert.equal((await keptCanada(NOW + 25 * HOUR, { sql: sql as never }))!.policy.at(-1)!.value, 2.5);
});

test("the dry reads store nothing and never print the key", async () => {
  const net = fetcher((u) => fred()(u));
  const dry = await dryBea({ now: NOW, env, fetch: net.f });
  assert.equal(dry.ok, true);
  assert.ok(!JSON.stringify(dry).includes(KEY));
  assert.equal((await dryBea({ now: NOW, env: {}, fetch: net.f })).ok, false);
  const bad = await dryBea({ now: NOW, env, fetch: (async (u: RequestInfo | URL) => { throw new Error(`failed ${String(u)}`); }) as typeof fetch });
  assert.equal(bad.ok, false);
  assert.ok(!JSON.stringify(bad).includes(KEY));
  assert.equal((await dryCanada({ now: NOW, fetch: fetcher(() => CSV).f })).ok, true);
  const no = await dryCanada({ now: NOW, fetch: fetcher(() => new Response("", { status: 429 })).f });
  assert.match(JSON.stringify(no), /refused 429: STOP/);
});

test("a BEA dry read with no day ahead is not ok, and shows whether FRED holds one at all", async () => {
  // As the site met it on 2026-12-28: every name right, every figure there, no release with a day to come.
  const none = await dryBea({ now: NOW, env, fetch: fetcher((u) => (/release\/dates/.test(u) ? { release_dates: /sort_order=desc/.test(u) ? [{ release_id: 53, date: "2026-12-23" }] : [] } : fred()(u))).f });
  assert.equal(none.ok, false);
  const said = none as unknown as { left: string[]; schedule: Array<{ id: number; rows: number; ahead: number; latest: string[] }> };
  assert.equal(said.left.filter((l) => /lists no day ahead/.test(l)).length, 3);
  assert.deepEqual(said.schedule.map((s) => [s.id, s.rows, s.ahead, s.latest]), [53, 54, 51, 10].map((id) => [id, 0, 0, ["2026-12-23"]]));
  // Today's release alone is not a day ahead.
  const today = await dryBea({ now: NOW, env, fetch: fetcher((u) => (/release\/dates/.test(u) ? { release_dates: [{ release_id: Number(new URL(u).searchParams.get("release_id")), date: "2026-12-28" }] } : fred()(u))).f });
  assert.equal(today.ok, false);
  // The request itself asks for days that have no figures yet.
  const net = fetcher((u) => fred()(u));
  await dryBea({ now: NOW, env, fetch: net.f });
  const dates = net.asked.filter((u) => /release\/dates/.test(u));
  assert.ok(dates.length >= 6 && dates.every((u) => /include_release_dates_with_no_data=true/.test(u)));
});

test("Canada's dry read says what it met: each kind of failure reads differently", async () => {
  const dry = async (f: typeof fetch) => JSON.parse(JSON.stringify(await dryCanada({ now: NOW, fetch: f }))) as { ok: boolean; refused?: number; missing?: string[]; met: Array<{ status: number | null; contentType: string | null; bytes: number | null; failed?: string }> };
  const answer = (body: string, status = 200, type = "text/csv") => fetcher(() => new Response(body, { status, headers: { "content-type": type } })).f;
  const good = await dry(answer(CSV));
  assert.deepEqual([good.ok, good.missing, good.met[0].status, good.met[0].contentType, good.met[0].bytes], [true, [], 200, "text/csv", CSV.length]);
  const says = async (f: typeof fetch) => (await dry(f)).missing![0];
  assert.match(await says(answer("")), /anything in it/);
  assert.match(await says(answer("<html>Just a moment</html>", 200, "text/html")), /web page/);
  assert.match(await says(answer("<?xml version='1.0'?><x/>", 200, "application/xml")), /XML/);
  assert.match(await says(answer("FREQ,REF_AREA,TIME\nD,CA,2026-12-17\n")), /column TIME_PERIOD/);
  assert.match(await says(answer("FREQ,REF_AREA,TIME_PERIOD,OBS_VALUE\nD,US,2026-12-17,3.9\n")), /row for Canada/);
  assert.match(await says(answer("FREQ,REF_AREA,TIME_PERIOD,OBS_VALUE\nD,CA,2026-10-17,2.5\n")), /newest is from 2026-10-17/);
  assert.match(await says(answer("not here", 404)), /it was 404/);
  assert.match(await says((async () => { throw new DOMException("late", "TimeoutError"); }) as typeof fetch), /timed out/);
  for (const status of [403, 418, 429, 451]) assert.deepEqual((({ ok, refused, met }) => [ok, refused, met[0].status])(await dry(answer("no", status))), [false, status, status]);
});

const xml = readFileSync(join(here, "../__fixtures__/govinfo/fr-package-mods.xml"), "utf8");
const FR_ID = "FR-2026-12-04";

test("Federal Register news from GovInfo: the old source's selection, its own source name, no backlog", () => {
  const items = frNewsItems(xml, FR_ID);
  assert.ok(items.length > 0);
  assert.ok(items.every((i) => i.url.startsWith("https://www.govinfo.gov/")));
  assert.ok(items.every((i) => /T12:00:00/.test(i.published ?? "")));
  // With no listing index only the market agencies' rules and proposed rules stay, as before.
  const rows = frNewsRows(xml, FR_ID, null, Date.parse("2026-12-05T12:00:00Z"));
  assert.equal(rows.length, items.filter((i) => i.keepAlways).length);
  assert.ok(rows.every((r) => r.source === "govinfo-fr"));
  assert.equal(isFrNews("2026-12-28", NOW), true);
  assert.equal(isFrNews("2026-12-26", NOW), true);
  assert.equal(isFrNews("2026-12-24", NOW), false);
  assert.equal(isFrNews("nonsense", NOW), false);
});

test("no replacement asks a stopped host", async () => {
  const kept: BeaKept = (await readBeaFred(async (u) => {
    assert.equal(new URL(u).hostname, "api.stlouisfed.org");
    return fred()(u);
  }, "2026-12-28"))!;
  assert.ok(kept);
  for (const s of STOPPED_SOURCES) assert.ok(!canadaUrl("2024-01-01").includes(s.host));
});

test("Binance: its data address is gated, no reader names it, old figures are dropped, and its questions say why", () => {
  for (const h of ["data-api.binance.vision", "binance.vision", "api.binance.com"]) assert.equal(gatedHost(h)?.gate, true, h);
  const src = fileURLToPath(new URL("../../", import.meta.url));
  const named = (readdirSync(src, { recursive: true }) as string[])
    .map((f) => f.replaceAll("\\", "/"))
    .filter((f) => /\.tsx?$/.test(f) && !/\.test\.ts$/.test(f) && !f.endsWith("changelog.ts"))
    .filter((f) => readFileSync(join(src, f), "utf8").split("\n").some((l) => /binance\.vision/i.test(l) && !/^\s*(\/\/|\*)/.test(l)))
    .sort();
  assert.deepEqual(named, ["lib/connections.ts", "lib/ingest/refused-hosts.ts", "lib/outside/stopped.ts"]);
  for (const lane of LANES) assert.ok(!hostsOf(lane).some((h) => /binance/.test(h)), lane);
  const c = CONNECTIONS.find((x) => x.host === "data-api.binance.vision")!;
  assert.match(gateNote(c) ?? "", /^Not asked: data-api\.binance\.vision is on the refused list/);

  const q: OutsideQuestion = { venue: "polymarket", title: "Bitcoin above 60,000 on December 5?", category: "crypto", closesAt: null, rules: "Resolves on the Binance 1 minute candle for BTC/USDT.", outcomes: [{ label: "Yes", price: 0.5 }] };
  assert.match(stoppedNotes(q).join(" "), /settles on Binance's own price, which is no longer read here/);
  assert.deepEqual(stoppedNotes({ ...q, rules: "Resolves on Coinbase's BTC/USD price." }), []);
  assert.equal(fromStopped({ id: "binance-settling-price", url: "https://www.binance.com/en/trade/BTC_USDT" }), true);
});
