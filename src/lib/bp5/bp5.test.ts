// bp5 (beat the price, round 5 of 30, 2026-12-26): nbm-centre-v1 (register 2026-12-26-bp5-weather-nbm-centre-forward),
// its once-a-day bulletin reader, the Economy rows' reasons and the read-only check. An in-memory Postgres and a fake
// bucket; no network.
import { closeAfter } from "../test-pglite.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { Sql } from "../db.ts";
import { bucketChance } from "../events.ts";
import { FeedRefused } from "../feed-cache.server.ts";
import { FEED_RULES } from "../feed-classes.ts";
import { WARM_JOBS } from "../feed-warm.server.ts";
import { bp5Params } from "./params.ts";
import { econOursWhy, keptNbm, nbmChallenger, nbmDue, nbmFields, nbmRefreshMs, type NbmCity, type NbmDay, type NbmKept } from "./nbm-centre.ts";
import { bp5NbmDry, readBoardBulletin, seedOffsets, setBp5NbmMode, warmBp5Nbm, BP5_UA } from "./nbm-read.server.ts";
import { bp5Check } from "./check.server.ts";

globalThis.fetch = (async (input: unknown) => {
  throw new Error(`no network in this test (asked ${String(input)})`);
}) as typeof fetch;

const P = bp5Params.nbm;
const src = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8");
const code = (p: string) => src(p).replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
const H = 3600_000;
const iso = (ms: number) => new Date(ms).toISOString();
// An injected clock: the bulletin's 13 UTC cycle of a December day, the 15 UTC write after it.
const CYCLE = Date.UTC(2026, 11, 27, 13);
const WRITE = CYCLE + 2 * H;
const dayOf = (ms: number) => iso(ms).slice(0, 10);
const D1 = dayOf(CYCLE + 24 * H);

async function memoryDb(): Promise<Sql> {
  const { PGlite } = await import("@electric-sql/pglite");
  const pg = closeAfter(new PGlite());
  await pg.exec(`
    create table kv (key text primary key, value jsonb, at timestamptz default now());
    create table estimates (
      id bigserial primary key, kind text not null, subject text not null, slot text not null,
      made_at timestamptz not null default now(), due_at timestamptz not null, quoted double precision,
      detail jsonb not null, graded_at timestamptz, hit boolean, outcome jsonb, unique (kind, subject, slot));`);
  const run = async <T,>(text: string, params: unknown[]) => (await pg.query<T>(text, params)).rows;
  const sql = (async <T,>(strings: TemplateStringsArray, ...values: unknown[]) => {
    let text = strings[0];
    values.forEach((_, i) => (text += `$${i + 1}${strings[i + 1]}`));
    return run<T>(text, values);
  }) as Sql;
  sql.query = <T,>(text: string, params: unknown[] = []) => run<T>(text, params);
  return sql;
}

// ------------------------------------------------------------------ a fake bulletin in the published layout
const pad = (n: number, w = 3) => String(n).padStart(w, " ");
/** One NBP station block, cycle 13 UTC, high at the 00 UTC columns and low at 12 UTC; `hi` and `lo` the medians of day 1. */
function block(id: string, cycleMs: number, hi: number, lo: number): string {
  const d = new Date(cycleMs);
  const head = ` ${id.padEnd(6)}  NBM  NBP GUIDANCE    ${String(d.getUTCMonth() + 1).padStart(2, "0")}/${String(d.getUTCDate()).padStart(2, "0")}/${d.getUTCFullYear()}  1300 UTC`;
  // Columns: 12Z next morning (FHR 23, a low), 00Z (FHR 35, day 1's high), 12Z (FHR 47, day 2's low), 00Z (FHR 59, day 2's high).
  const fhr = [23, 35, 47, 59];
  const p5 = [lo - 3, hi, lo, hi + 2];
  const row = (label: string, xs: number[]) => ` ${label.padEnd(5)} ${xs.map((x, i) => pad(x) + (i % 2 === 0 ? "|" : "")).join("")}`;
  return [head, " UTC    12| 00  12| 00", row("FHR", fhr), row("TXNMN", p5), row("TXNSD", [1, 2, 2, 3]), row("TXNP1", p5.map((x) => x - 3)), row("TXNP5", p5), row("TXNP9", p5.map((x) => x + 4)), "", ""].join("\n");
}
// About 900 other stations in ASCII order around ours, so the file is the size of a real one's slice (over 100 KB).
const L = (n: number) => String.fromCharCode(65 + (n % 26));
const FILLERS = Array.from({ length: 900 }, (_, i) => `K${L(i)}${L(Math.floor(i / 26))}${Math.floor(i / 676)}`);
function bulletin(cycleMs: number): string {
  const ids = [...new Set([...FILLERS, ...P.stations])].sort();
  return "1\n\n" + ids.map((id) => block(id, cycleMs, 40 + (id.charCodeAt(2) % 20), 25 + (id.charCodeAt(3) % 10))).join("");
}
type Asked = { url: string; range: string | null; ua: string | null };
function bucket(cycleMs: number, opts: { refuse?: number; noList?: boolean } = {}) {
  const text = bulletin(cycleMs);
  const d = new Date(cycleMs);
  const key = `blend.${iso(cycleMs).slice(0, 10).replace(/-/g, "")}/${String(d.getUTCHours()).padStart(2, "0")}/text/blend_nbptx.t${String(d.getUTCHours()).padStart(2, "0")}z`;
  const asked: Asked[] = [];
  const fetchImpl = (async (url: string, init: { headers?: Record<string, string> } = {}) => {
    const h = init.headers ?? {};
    asked.push({ url: String(url), range: h.Range ?? null, ua: h["User-Agent"] ?? null });
    if (opts.refuse) return new Response("no", { status: opts.refuse });
    if (String(url).includes("list-type=2")) {
      const prefix = decodeURIComponent(new URL(String(url)).searchParams.get("prefix") ?? "");
      const hit = !opts.noList && key.startsWith(prefix);
      return new Response(`<?xml version="1.0"?><ListBucketResult>${hit ? `<Contents><Key>${key}</Key><Size>${text.length}</Size></Contents>` : ""}</ListBucketResult>`, { status: 200 });
    }
    const m = /bytes=(\d+)-(\d+)/.exec(h.Range ?? "");
    if (!m) return new Response("whole file refused in this test", { status: 400 });
    return new Response(text.slice(Number(m[1]), Number(m[2]) + 1), { status: 206 });
  }) as unknown as typeof fetch;
  return { fetchImpl, asked, key, text };
}

// ------------------------------------------------------------------ the challenger (pure)
const STRIKES = [
  { ticker: "T-B39", strike: { type: "less", floor: null, cap: 40 } },
  { ticker: "T-B40", strike: { type: "between", floor: 40, cap: 41 } },
  { ticker: "T-B42", strike: { type: "between", floor: 42, cap: 43 } },
  { ticker: "T-B44", strike: { type: "between", floor: 44, cap: 45 } },
  { ticker: "T-T45", strike: { type: "greater", floor: 45, cap: null } },
];
const keptOf = (over: Partial<{ cycle: string; readAt: string; p50: number | null; kind: "high" | "low"; date: string; id: string }> = {}): NbmKept => ({
  rows: [{ id: over.id ?? "KMDW", cycle: over.cycle ?? iso(CYCLE), temps: [{ kind: over.kind ?? "high", date: over.date ?? D1, p10: 38, p50: over.p50 === undefined ? 42 : over.p50, p90: 47, mean: 43.4, sd: 2, validAt: iso(CYCLE + 35 * H) }] }],
  readAt: over.readAt ?? iso(CYCLE + 90 * 60_000),
  off: null,
});
const CITY: NbmCity = { station: "KMDW", kind: "high", spread: 2.4, readAt: iso(WRITE - 60_000) };
const DAY: NbmDay = { day: D1, rows: STRIKES };

test("nbm-centre-v1 is the stored chance's range rule centred on the blend's station median, and a partition adds to one", () => {
  const res = nbmChallenger(CITY, DAY, keptOf(), WRITE);
  assert.equal(res.why, null);
  for (const r of STRIKES) assert.equal(res.rows.get(r.ticker)!.oursNbm, Math.round(bucketChance(r.strike as never, [42], 2.4)! * 1e6) / 1e6);
  const sum = [...res.rows.values()].reduce((a, r) => a + r.oursNbm, 0);
  assert.ok(Math.abs(sum - 1) < 1e-5, `sum ${sum}`);
  const f = nbmFields(res, "T-B42");
  assert.equal(f.nbmV, "nbm-centre-v1");
  assert.equal(f.centreNbm, 42);
  assert.equal(f.nbmCycle, iso(CYCLE));
  assert.deepEqual(nbmFields(res, "T-NONE"), { oursNbm: null, oursNbmWhy: "no range", nbmV: "nbm-centre-v1" });
});

test("nbm-centre-v1 never reads the price: the rows' crowd figures do not move it", () => {
  const priced = { day: D1, rows: STRIKES.map((r, i) => ({ ...r, crowd: 0.1 * (i + 1) })) };
  assert.deepEqual([...nbmChallenger(CITY, priced, keptOf(), WRITE).rows], [...nbmChallenger(CITY, DAY, keptOf(), WRITE).rows]);
  assert.ok(!/crowd|price/.test(code("./nbm-centre.ts").split("export function nbmChallenger")[1].split("export function nbmFields")[0]));
});

test("nbm-centre-v1 is silent, with its reason, on every rule of the entry", () => {
  const why = (city: NbmCity = CITY, kept: NbmKept = keptOf(), day: NbmDay = DAY) => nbmChallenger(city, day, kept, WRITE).why;
  assert.equal(why(CITY, keptNbm(null)), "no bulletin kept (the reader is off until mode=bp5-nbm-on)");
  assert.equal(why({ ...CITY, spread: null }), "no station correction");
  assert.equal(why({ ...CITY, readAt: iso(WRITE + 1) }), "board read after the write");
  assert.equal(why(CITY, keptOf({ readAt: iso(WRITE + 1) })), "bulletin read after the write");
  assert.equal(why(CITY, keptOf({ cycle: iso(WRITE + H) })), "bulletin cycle after the write");
  assert.equal(why(CITY, keptOf({ cycle: iso(WRITE - (P.maxCycleAgeHours * H + 1)) })), "bulletin cycle too old");
  assert.equal(why(CITY, keptOf({ cycle: iso(WRITE - P.maxCycleAgeHours * H) })), null, "exactly 36 hours old still speaks");
  assert.equal(why(CITY, keptOf({ id: "KBOS" })), "no bulletin block for the station");
  assert.equal(why(CITY, keptOf({ p50: null })), "no median for the day");
  assert.equal(why(CITY, keptOf({ kind: "low" })), "no median for the day", "a high station never takes the low's column");
  assert.equal(why({ ...CITY, kind: "low" }, keptOf({ kind: "low" })), null);
  assert.equal(why(CITY, keptOf(), { day: D1, rows: [{ ticker: "X" }] }), "no range");
});

test("the once-a-day rule: at most one read a UTC day, from 14:30Z, and loadFeed's refresh agrees", () => {
  const day = Date.UTC(2026, 11, 28);
  const at = (h: number, m = 0) => day + h * H + m * 60_000;
  const yesterday = iso(at(-24 + 14, 40));
  assert.equal(nbmDue(yesterday, at(14, 29)).due, false, "before 14:30Z yesterday's read counts");
  assert.equal(nbmDue(yesterday, at(14, 30)).due, true);
  assert.equal(nbmDue(iso(at(14, 35)), at(23, 59)).due, false);
  assert.equal(nbmDue(iso(at(14, 35)), at(24 + 14, 29)).due, false);
  assert.equal(nbmDue(iso(at(14, 35)), at(24 + 14, 30)).due, true);
  assert.equal(nbmDue(null, at(3)).due, true, "never read: due at once");
  for (const [read, now] of [[yesterday, at(14, 29)], [yesterday, at(15)], [iso(at(14, 35)), at(20)]] as const) {
    const fresh = now - Date.parse(read) < nbmRefreshMs(read, now);
    assert.equal(fresh, !nbmDue(read, now).due, `${read} at ${iso(now)}`);
  }
});

test("the kept copy reads loadFeed's stored shape and the off marker", () => {
  const rows = keptOf().rows;
  const k = keptNbm({ at: CYCLE + 2 * H, data: { rows, fetchedAt: CYCLE + 90 * 60_000, warnings: [] } });
  assert.equal(k.off, null);
  assert.equal(k.readAt, iso(CYCLE + 90 * 60_000));
  assert.equal(k.rows.length, 1);
  const marker = keptNbm(JSON.stringify({ at: 1, data: null, off: "off until the dry read and mode=bp5-nbm-on" }));
  assert.match(marker.off!, /off until/);
  assert.equal(marker.readAt, null, "the off marker's time is not a read");
  assert.deepEqual(seedOffsets({ data: { rows: [{ id: "KMDW", offset: 10 }] } }, { data: { rows: [{ id: "KMDW", offset: 99 }, { id: "KAUS", offset: 5 }] } }), { KMDW: 10, KAUS: 5 });
});

// ------------------------------------------------------------------ the reader (fake bucket)
test("the bulletin read finds all seven board stations, through the pacer, with the site's User-Agent and small ranges only", async () => {
  const b = bucket(CYCLE);
  const r = await readBoardBulletin(b.fetchImpl, CYCLE + 100 * 60_000, {});
  assert.deepEqual(r.rows.map((x) => x.id), [...P.stations].sort());
  assert.deepEqual(r.missing, []);
  assert.equal(r.file, b.key);
  assert.ok(r.listings >= 1 && r.listings <= 3);
  assert.ok(r.ranges <= P.maxRanges, `${r.ranges} ranges`);
  assert.ok(b.asked.every((a) => a.ua === BP5_UA && new URL(a.url).host === "noaa-nbm-grib2-pds.s3.amazonaws.com"));
  assert.ok(b.asked.filter((a) => !a.url.includes("list-type")).every((a) => a.range && Number(a.range.split("-")[1]) - Number(a.range.split("=")[1].split("-")[0]) <= 2 * P.keptWindow));
  const mdw = r.rows.find((x) => x.id === "KMDW")!;
  const hi = mdw.temps.find((t) => t.kind === "high" && t.date === D1)!;
  assert.equal(hi.p50, 40 + ("KMDW".charCodeAt(2) % 20));
  // Seeded with the offsets found, the next read takes one range a station.
  const seeds = Object.fromEntries(r.rows.map((x) => [x.id, x.offset!]));
  const b2 = bucket(CYCLE);
  const r2 = await readBoardBulletin(b2.fetchImpl, CYCLE + 100 * 60_000, seeds);
  assert.equal(r2.rows.length, 7);
  assert.equal(r2.ranges, 7, JSON.stringify(seeds));
});

test("a refusal stops the read at once: one request, FeedRefused, no other host", async () => {
  const b = bucket(CYCLE, { refuse: 403 });
  await assert.rejects(readBoardBulletin(b.fetchImpl, CYCLE + 100 * 60_000, {}), (e: unknown) => e instanceof FeedRefused && (e as FeedRefused).status === 403);
  assert.equal(b.asked.length, 1);
  const dry = await bp5NbmDry(null, { fetch: bucket(CYCLE, { refuse: 429 }).fetchImpl, now: CYCLE + 100 * 60_000 });
  assert.equal(dry.ok, false);
  assert.match(String(dry.note), /refused 429: STOP/);
});

test("the dry read prints the seven stations and stores nothing", async () => {
  const sql = await memoryDb();
  const b = bucket(CYCLE);
  const out = await bp5NbmDry(sql, { fetch: b.fetchImpl, now: CYCLE + 100 * 60_000 });
  assert.equal(out.ok, true);
  assert.equal(out.stations!.length, 7);
  assert.equal((await sql`select count(*)::int as n from kv`)[0].n, 0);
});

test("the warm job asks nothing while off, then reads once a UTC day; a failed attempt is not retried the same day", async () => {
  const sql = await memoryDb();
  const b = bucket(CYCLE);
  const now = CYCLE + 100 * 60_000; // 14:40Z
  const off = await warmBp5Nbm(sql, { fetch: b.fetchImpl, now });
  assert.match(String((off as { note: string }).note), /off until/);
  assert.equal(b.asked.length, 0);
  assert.match(keptNbm((await sql<{ value: unknown }>`select value from kv where key = ${P.key}`)[0].value).off!, /off until/);
  await setBp5NbmMode(sql, true, now);
  await warmBp5Nbm(sql, { fetch: b.fetchImpl, now });
  const first = b.asked.length;
  assert.ok(first > 0);
  const kept = keptNbm((await sql<{ value: unknown }>`select value from kv where key = ${P.key}`)[0].value);
  assert.equal(kept.rows.length, 7);
  assert.equal(kept.off, null);
  await warmBp5Nbm(sql, { fetch: b.fetchImpl, now: now + 5 * H });
  assert.equal(b.asked.length, first, "a copy read today asks nothing");
  // The next day: one read again. A refused bucket: one attempt, then nothing until the following day.
  const r = bucket(CYCLE + 24 * H, { refuse: 503 });
  await warmBp5Nbm(sql, { fetch: r.fetchImpl, now: now + 24 * H });
  const tries = r.asked.length;
  assert.ok(tries > 0);
  await warmBp5Nbm(sql, { fetch: r.fetchImpl, now: now + 25 * H });
  assert.equal(r.asked.length, tries, "a failed attempt is not retried the same UTC day");
  assert.equal(keptNbm((await sql<{ value: unknown }>`select value from kv where key = ${P.key}`)[0].value).rows.length, 7, "the last good copy stays");
});

// ------------------------------------------------------------------ Economy reasons (brief item 3)
test("each Economy row names its pick's basis and, without an own chance, why", () => {
  const src = { basis: "source" as const, partial: false, source: "Cleveland Fed", byTicker: { A: 0.4 } };
  assert.deepEqual(econOursWhy(src, "A", 3, 1), { pickBasis: "source", pickSource: "Cleveland Fed", pickPartial: false });
  assert.equal(econOursWhy(src, "B", 3, 1).oursWhy, "the source speaks on other outcomes of this card, not this one");
  const crowd = { basis: "crowd" as const, partial: false, source: null, byTicker: {} };
  assert.equal(econOursWhy(crowd, "A", 0, 0).oursWhy, "no outside source answered for this card");
  assert.equal(econOursWhy(crowd, "A", 4, 0).oursWhy, "no outside source states a chance for this card's outcomes");
  assert.equal(econOursWhy(crowd, "A", 4, 2).oursWhy, "a source states a chance, but for no outcome named on this card");
  assert.equal(econOursWhy(null, "A", 0, 0).oursWhy, "the card has no pick");
});

// ------------------------------------------------------------------ the check route (counts only) and the wiring
test("bp5-check counts the challengers by write and the Economy reasons, and selects no outcome", async () => {
  const sql = await memoryDb();
  const ins = (subject: string, made: string, detail: Record<string, unknown>) => sql`insert into estimates (kind, subject, slot, made_at, due_at, quoted, detail, hit) values ('crowd', ${subject}, ${made.slice(0, 10)}, ${made}::timestamptz, ${made}::timestamptz, 0.3, ${JSON.stringify(detail)}::jsonb, true)`;
  const w = new Date(Date.now() - 2 * H).toISOString();
  await ins("W1", w, { group: "Weather", oursNws: 0.2, oursEns: null, oursEnsWhy: "no nbm figure stored", oursNbm: 0.25 });
  await ins("W2", w, { group: "Weather", oursNws: null, oursNwsWhy: "no range", oursEns: 0.3, oursNbm: null, oursNbmWhy: "bulletin cycle too old" });
  await ins("E1", w, { group: "Economy", ours: 0.4, pickBasis: "source" });
  await ins("E2", w, { group: "Economy", ours: null, pickBasis: "crowd", oursWhy: "no outside source states a chance for this card's outcomes" });
  await ins("E3", w, { group: "Economy", ours: null });
  const out = await bp5Check(sql);
  const wr = out.weather.byWrite.at(-1)!;
  assert.deepEqual([wr.rows, wr.nws, wr.ens, wr.nbm], [2, 1, 1, 1]);
  assert.ok(out.weather.silent.some((s) => s.field === "nbm" && s.why === "bulletin cycle too old" && s.n === 1));
  const e = out.economy.byDay.at(-1)!;
  assert.equal(e.rows, 3);
  assert.equal(e.withOurs, 1);
  assert.equal(e.reasons["(written before bp5: no reason stored)"], 1);
  assert.equal(out.economy.firstRows!.subjects, 3);
  assert.ok(!/\bhit\b|outcome|graded_at/.test(code("./check.server.ts")), "no outcome is selected");
});

test("wiring: the Weather and Economy rows, the warm job, the feed rule and the window-guarded routes", () => {
  const ledger = code("../ledger.server.ts");
  assert.match(ledger, /\.\.\.nbmFields\(nbm, row\.ticker\), \.\.\.ensFields\(ens, row\.ticker\), \.\.\.trail \}\)\]\);/);
  assert.match(ledger, /nbmChallenger\(\{ station: city\.station, kind: city\.kind, spread: city\.spread \?\? null, readAt: city\.readAt \}, forecast, nbmKept, writeAt\)/);
  assert.match(ledger, /\.\.\.econOursWhy\(event\.ourPick, row\.ticker,/);
  const rule = FEED_RULES.find((r) => r.key === P.key)!;
  assert.equal(rule.everyMs, 24 * H);
  assert.equal(rule.job, "bp5 nbm");
  assert.deepEqual(rule.hosts, ["noaa-nbm-grib2-pds.s3.amazonaws.com"]);
  assert.ok(WARM_JOBS["bp5 nbm"]);
  const jobs = code("../../routes/api/jobs.ts");
  const part = jobs.split('if (modeArg === "bp5-check"')[1].split("if (modeArg ===")[0];
  assert.match(part, /tickWindowOpen\(new Date\(\)\)/);
  assert.match(jobs, /modeArg === "bp5-nbm-dry"[\s\S]{0,40}params\.get\("dry"\) !== "1"/);
});
