// media7's three news sources (2026-12-20): Cision Canada's wire, the EU medicines agency and four UK regulators on
// GOV.UK. Pinned to trimmed copies of each feed read once from the build machine on 2026-12-20.
//   node --experimental-strip-types --test src/lib/media7/sources.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { NEWS_SOURCES, buildNameIndex, normalise, parseRss, assignClusters } from "../news-pipeline.ts";
import { CONNECTIONS } from "../connections.ts";
import { outletOf } from "../sentiment-core/outlets.ts";
import { refusedHost } from "../ingest/refused-hosts.ts";

const FIX = new URL("../__fixtures__/news-pipeline/", import.meta.url);
const read = (id: string) => readFileSync(new URL(`${id}.xml`, FIX), "utf8");
const src = (id: string) => NEWS_SOURCES.find((s) => s.id === id)!;
const IDS = ["newswire-ca", "ema-medicines", "ukgov-regulators"];
// Read times are taken a minute after the newest saved item, so no believable-time rule depends on today's date.
const fetchedAfter = (xml: string) => Math.max(...parseRss(xml).map((r) => Date.parse(r.published ?? ""))) + 60_000;

test("each new source has its own host, a connection row, a refusal watch, terms on record and no refused host", async () => {
  const watch = (await import("../source-watch.ts")) as Record<string, unknown>;
  const text = JSON.stringify(watch);
  for (const id of IDS) {
    const s = src(id);
    assert.ok(s, id);
    assert.equal(NEWS_SOURCES.filter((x) => x.host === s.host).length, 1, `${id} is the only reader of ${s.host}`);
    assert.equal(CONNECTIONS.find((c) => c.id === s.connection)?.host, s.host, id);
    assert.ok(text.includes(`"${s.connection}"`), `${id} is in the news refusals watch`);
    assert.ok(s.terms.length > 40 && /robots/.test(s.terms), id);
    assert.equal(refusedHost(s.host, "any"), null, `${s.host} is not refused`);
    assert.ok(s.maxAgeHours >= 2 * (s.everyMin / 60), id);
  }
});

test("Cision Canada: a New York listing named in the release tags high, and the voice is the company's own", () => {
  const s = src("newswire-ca");
  const xml = read(s.id);
  const index = buildNameIndex([{ symbol: "MKL", name: "Markel Group Inc.", sector: "Finance" }]);
  const rows = parseRss(xml).map((r) => normalise(r, s, index, fetchedAfter(xml))!);
  const markel = rows.find((r) => /Markel/.test(r.title))!;
  assert.deepEqual(markel.tickers, ["MKL"]);
  assert.equal(markel.tags[0].confidence, "high");
  assert.ok(rows.filter((r) => r !== markel).every((r) => !r.tickers.length), "the other releases name no listing");
  assert.equal(outletOf(s.name, s.id, markel.url, markel.title).voice, "company");
});

test("a release on both Cision wires is one story: the same title within a day shares a cluster", () => {
  const ca = parseRss(read("newswire-ca")).map((r) => normalise(r, src("newswire-ca"), null, fetchedAfter(read("newswire-ca")))!);
  const one = ca[0];
  const us = { ...one, id: "us-copy", source: "prnewswire", url: one.url.replace("www.newswire.ca", "www.prnewswire.com") };
  const clusters = assignClusters([one, us], []);
  assert.equal(clusters.get(one.id), clusters.get("us-copy"));
});

test("EMA and the UK regulators parse, sit in the regulator lane, and count as official voices", () => {
  for (const id of ["ema-medicines", "ukgov-regulators"]) {
    const s = src(id);
    const xml = read(id);
    const raws = parseRss(xml);
    assert.ok(raws.length >= 4, id);
    for (const r of raws) {
      const row = normalise(r, s, null, fetchedAfter(xml))!;
      assert.equal(row.lane, "regulator");
      assert.ok(row.published, `${id}: ${r.title}`);
      assert.equal(outletOf(s.name, s.id, row.url, row.title).voice, "official", id);
    }
  }
  const ema = parseRss(read("ema-medicines")).map((r) => normalise(r, src("ema-medicines"), null, fetchedAfter(read("ema-medicines")))!);
  assert.ok(ema.every((r) => r.sectors.includes("Health Care")));
  const uk = parseRss(read("ukgov-regulators")).map((r) => r.title);
  assert.ok(uk.some((t) => /^CMA /.test(t)) && uk.some((t) => /recalled/.test(t)));
});
