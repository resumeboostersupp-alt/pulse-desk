// GovInfo: parsing the recorded answers, the market-relevant list, executive-order and bill matching, and the
// collector's key handling and refusal pause. Fixtures: src/lib/__fixtures__/govinfo (read 2026-12-07 with DEMO_KEY).
//
//   node --experimental-strip-types --test src/lib/govinfo.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  actName,
  collectionUrl,
  digestOf,
  emptyStore,
  enrolledFromPackage,
  eoFact,
  findEoNumber,
  lawFact,
  lawFromPackage,
  mergeDocs,
  nextOffsetMark,
  parseCollection,
  parseFrMods,
  parseLawMods,
  topicsOf,
  type FrDoc,
  type GovInfoStore,
} from "./govinfo.ts";
import { collectGovInfo, makeGovInfoReader, newYorkDay, PAUSE_KEY, STORE_KEY, type GovInfoDeps } from "./govinfo.server.ts";

const fx = join(dirname(fileURLToPath(import.meta.url)), "__fixtures__", "govinfo");
const read = (f: string) => readFileSync(join(fx, f), "utf8");
const NOW = Date.parse("2026-12-07T15:00:00Z"); // a Monday

// ------------------------------------------------------------------------------------------------ parsing

test("collection pages: packages and the next offsetMark", () => {
  const page = parseCollection(JSON.parse(read("fr-collection.json")));
  assert.ok(page);
  assert.equal(page.packages.length, 4);
  assert.deepEqual(page.packages.map((p) => p.packageId).sort(), ["FR-2026-12-02", "FR-2026-12-03", "FR-2026-12-04", "FR-2026-12-07"]);
  assert.equal(page.next, null);
  assert.equal(nextOffsetMark("https://api.govinfo.gov/collections/PLAW/2026-09-01T00:00:00Z?offsetMark=AoJ4%2F%2BK&pageSize=5"), "AoJ4/+K");
  assert.equal(parseCollection({ error: { code: "OVER_RATE_LIMIT" } }), null);
  const laws = parseCollection(JSON.parse(read("plaw-collection.json")));
  assert.ok(laws);
  const law = lawFromPackage(laws.packages[0]);
  assert.deepEqual(law && { congress: law.congress, number: law.number, title: law.title, date: law.date }, { congress: 119, number: 149, title: "Veterans' Compensation Cost-of-Living Adjustment Act of 2026", date: "2026-11-23" });
});

test("addresses never hold a key", () => {
  const u = collectionUrl("PLAW", "2025-01-03T00:00:00Z", { congress: 119, docClass: "PUBLIC", pageSize: 1000 });
  assert.equal(u, "https://api.govinfo.gov/collections/PLAW/2025-01-03T00:00:00Z?pageSize=1000&offsetMark=*&congress=119&docClass=PUBLIC");
  assert.ok(!/api_key/i.test(u));
});

test("an issue's MODS record: documents, classes, citations and the market-relevant tags", () => {
  const docs = parseFrMods(read("fr-package-mods.xml"), "FR-2026-12-04");
  const by = (id: string) => docs.find((d) => d.id === id);
  assert.equal(docs.length, 10);
  assert.ok(docs.every((d) => d.date === "2026-12-04"));
  // Interior's interim final rule under the Defense Production Act (the title alone does not say so; the summary does).
  assert.deepEqual(by("2026-24642")?.topics, ["dpa"]);
  assert.equal(by("2026-24642")?.cite, "91 FR 79526");
  assert.deepEqual(by("2026-24611")?.topics, ["sanctions"]); // OFAC
  assert.deepEqual(by("2026-24600")?.topics, ["trade"]); // USTR, Harmonized Tariff Schedule
  assert.equal(by("2026-24611")?.url, "https://www.govinfo.gov/app/details/FR-2026-12-04/2026-24611");
  // Routine filings stay out: exchange rule filings, one product's duty order, FERC's daily notices, a licensing board.
  const left = docs.filter((d) => d.topics.length === 0).map((d) => d.title);
  assert.ok(left.some((t) => /^Self-Regulatory Organizations; BOX/.test(t)));
  assert.ok(left.some((t) => /Chromium Trioxide From India: Countervailing/.test(t)));
  assert.ok(left.some((t) => /Combined Notice of Filings/.test(t)));
  assert.ok(left.some((t) => /Homestake Mining/.test(t)));
  // The SEC's own rule is kept; FDA's licence determination is kept.
  assert.ok(docs.some((d) => d.topics.includes("sec") && /Proxy Voting/.test(d.title)));
  assert.ok(docs.some((d) => d.topics.includes("fda") && /ANDEXXA/.test(d.title)));
  // The presidential document: EO number, signing date, citation.
  const eo = by("2025-06063");
  assert.ok(eo);
  assert.equal(eo.cls, "PRESDOCU");
  assert.equal(eo.pdType, "EXECORD");
  assert.equal(eo.pdNumber, 14257);
  assert.equal(eo.signed, "2025-04-02");
  assert.equal(eo.cite, "90 FR 15041");
  assert.ok(eo.topics.includes("presidential") && eo.topics.includes("trade"));
});

test("one document's own MODS record parses the same way", () => {
  const [eo] = parseFrMods(read("eo-granule-mods.xml"), "FR-2025-04-07");
  assert.equal(eo.id, "2025-06063");
  assert.equal(eo.date, "2025-04-07");
  assert.equal(eo.pdNumber, 14257);
  assert.equal(eo.signed, "2025-04-02");
  assert.equal(eo.title.startsWith("Regulating Imports With a Reciprocal Tariff"), true);
  assert.deepEqual(parseFrMods("not xml", "FR-2026-12-04"), []);
  assert.deepEqual(parseFrMods(read("eo-granule-mods.xml"), "not-an-issue-id").length, 1); // date read from the record
});

test("a public law's record names its bill, primary first", () => {
  assert.deepEqual(parseLawMods(read("plaw-mods.xml")), [
    { type: "hr", number: 8552, primary: true },
    { type: "s", number: 2392, primary: false },
  ]);
  assert.equal(parseLawMods("<mods></mods>"), null);
});

test("enrolled bills and laws from package ids; anything else is dropped", () => {
  const p = (packageId: string) => ({ packageId, lastModified: "", dateIssued: "2026-12-01", title: "A bill", docClass: "", congress: 119 });
  assert.deepEqual(enrolledFromPackage(p("BILLS-119hr8552enr")), { congress: 119, type: "hr", number: 8552, title: "A bill", date: "2026-12-01", url: "https://www.govinfo.gov/app/details/BILLS-119hr8552enr" });
  assert.equal(enrolledFromPackage(p("BILLS-119hr11232ih")), null);
  assert.equal(lawFromPackage(p("PLAW-119pvt3")), null);
});

test("the topic list: tariffs, Section 232, minerals, energy without FERC, SEC and CFTC rules only", () => {
  assert.deepEqual(topicsOf({ cls: "PRESDOCU", title: "Adjusting Imports of Processed Critical Minerals and Their Derivative Products Into the United States", agencies: ["Executive Office of the President"] }).sort(), ["minerals", "presidential", "s232"]);
  assert.deepEqual(topicsOf({ cls: "NOTICE", title: "Stainless Steel Flanges From India: Preliminary Results of Antidumping Duty Administrative Review", agencies: ["DEPARTMENT OF COMMERCE", "International Trade Administration"] }), []);
  assert.deepEqual(topicsOf({ cls: "NOTICE", title: "Combined Notice of Filings", agencies: ["DEPARTMENT OF ENERGY", "Federal Energy Regulatory Commission"] }), []);
  assert.deepEqual(topicsOf({ cls: "RULE", title: "Energy Conservation Program", agencies: ["DEPARTMENT OF ENERGY"] }), ["energy"]);
  assert.deepEqual(topicsOf({ cls: "NOTICE", title: "Self-Regulatory Organizations; Cboe", agencies: ["SECURITIES AND EXCHANGE COMMISSION"] }), []);
  assert.deepEqual(topicsOf({ cls: "PRORULE", title: "Position Limits", agencies: ["COMMODITY FUTURES TRADING COMMISSION"] }), ["cftc"]);
  // a notice's uranium licence is not kept: minerals are matched on a notice's title only for the listed words
  assert.deepEqual(topicsOf({ cls: "NOTICE", title: "Homestake Mining Company of California; Establishment of Atomic Safety and Licensing Board", agencies: ["NUCLEAR REGULATORY COMMISSION"] }), []);
});

test("keeping: presidential documents 400 days, others 60, untagged never", () => {
  const d = (id: string, date: string, cls: string, topics: FrDoc["topics"]): FrDoc => ({ id, date, cls, title: id, agencies: [], cite: null, url: "", topics });
  const out = mergeDocs([d("a", "2026-01-10", "PRESDOCU", ["presidential"]), d("b", "2026-09-01", "RULE", ["sec"]), d("c", "2026-12-01", "NOTICE", [])], [d("e", "2026-12-04", "RULE", ["dpa"])], NOW);
  assert.deepEqual(out.map((x) => x.id), ["e", "a"]);
});

// ------------------------------------------------------------------------------------------------ executive orders

test("EO numbers: the written forms, and nothing else", () => {
  assert.equal(findEoNumber("Will Trump revoke Executive Order 14257?"), 14257);
  assert.equal(findEoNumber("EO 14,257 rescinded by June?"), 14257);
  assert.equal(findEoNumber("E.O. 14257"), 14257);
  assert.equal(findEoNumber("executive order no. 14110"), 14110);
  assert.equal(findEoNumber("Will Trump sign an executive order on AI in 2026?"), null);
  assert.equal(findEoNumber("Order 14257 widgets"), null);
  assert.equal(findEoNumber("EO 2025"), null);
});

function storeWith(docs: FrDoc[], issues: string[]): GovInfoStore {
  const s = emptyStore();
  s.fr.docs = docs;
  s.fr.issues = issues;
  return s;
}
const EO: FrDoc = { id: "2025-06063", date: "2025-04-07", cls: "PRESDOCU", title: "Regulating Imports With a Reciprocal Tariff To Rectify Trade Practices", agencies: ["Executive Office of the President"], cite: "90 FR 15041", url: "https://www.govinfo.gov/app/details/FR-2025-04-07/2025-06063", topics: ["presidential", "trade"], pdType: "EXECORD", pdNumber: 14257, signed: "2025-04-02" };
const EO2: FrDoc = { ...EO, id: "2026-24000", date: "2026-11-20", title: "Ensuring American Leadership in Critical Minerals Processing", pdNumber: 14390, signed: "2026-11-17", cite: "91 FR 70001", topics: ["presidential", "minerals"] };

test("an EO named by number is settled only by that number", () => {
  const s = storeWith([EO, EO2], ["2025-04-07", "2026-11-20", "2026-12-04"]);
  const hit = eoFact({ title: "Will Executive Order 14257 be revoked before 2027?" }, s);
  assert.equal(hit?.kind, "settled");
  assert.equal(hit?.text, 'GovInfo: EO 14257 signed Apr 2, 2025 (90 FR 15041), "Regulating Imports With a Reciprocal Tariff To Rectify Trade Practices"');
  const miss = eoFact({ title: "Will Trump sign EO 14400 by December 31?" }, s);
  assert.equal(miss?.kind, "none");
  assert.match(miss?.text ?? "", /^No EO 14400 in the Federal Register issues read from Apr 7, 2025 through Dec 4, 2026\./);
  const old = eoFact({ title: "Will EO 13800 be revoked?" }, s);
  assert.equal(old?.kind, "none");
  assert.match(old?.text ?? "", /older than the Federal Register issues this site has read/);
});

test("an EO question with no number gets a possible match at most, never a settlement", () => {
  const s = storeWith([EO, EO2], ["2026-11-20", "2026-12-04"]);
  const f = eoFact({ title: "Will Trump sign an executive order on critical minerals processing in November?" }, s);
  assert.equal(f?.kind, "possible");
  assert.match(f?.text ?? "", /^Possible match, not settled: EO 14390/);
  const none = eoFact({ title: "Will Trump sign an executive order on daylight saving time?" }, s);
  assert.equal(none?.kind, "none");
  assert.match(none?.text ?? "", /No executive order with a title sharing this question's words/);
  s.fr.pending = [{ packageId: "FR-2026-12-07", dateIssued: "2026-12-07" }];
  assert.match(eoFact({ title: "Will Trump sign an executive order on daylight saving time?" }, s)?.text ?? "", /1 issue is in that span still to be read\./);
  assert.equal(eoFact({ title: "Will the Fed cut rates?" }, s), null);
  assert.equal(eoFact({ title: "Will Trump sign an executive order on AI?" }, storeWith([], [])), null);
});

// ------------------------------------------------------------------------------------------------ laws

function lawStore(): GovInfoStore {
  const s = emptyStore();
  s.laws.items = [
    { congress: 119, number: 149, title: "Veterans' Compensation Cost-of-Living Adjustment Act of 2026", date: "2026-11-23", url: "https://www.govinfo.gov/app/details/PLAW-119publ149", bills: [{ type: "hr", number: 8552, primary: true }, { type: "s", number: 2392, primary: false }] },
  ];
  s.enr.items = [{ congress: 119, type: "s", number: 1582, title: "GENIUS Act", date: "2026-07-17", url: "https://www.govinfo.gov/app/details/BILLS-119s1582enr" }];
  return s;
}

test("bill numbers: a law's primary bill settles, a companion bill is only a possible match", () => {
  const s = lawStore();
  const at = "2026-12-07T14:00:00.000Z";
  const hit = lawFact({ congress: 119, type: "hr", number: 8552 }, "", s, at);
  assert.equal(hit?.kind, "settled");
  assert.equal(hit?.text, "GovInfo: H.R. 8552 became Public Law 119-149, dated Nov 23, 2026 (\"Veterans' Compensation Cost-of-Living Adjustment Act of 2026\")");
  assert.equal(lawFact({ congress: 119, type: "s", number: 2392 }, "", s, at)?.kind, "possible");
  // the same number in another chamber or Congress is not a match
  assert.equal(lawFact({ congress: 119, type: "s", number: 8552 }, "", s, at)?.kind, "none");
  assert.equal(lawFact({ congress: 118, type: "hr", number: 8552 }, "", s, at)?.kind, "none");
  const enr = lawFact({ congress: 119, type: "s", number: 1582 }, "", s, at);
  assert.match(enr?.text ?? "", /^GovInfo: S\. 1582 passed both chambers \(enrolled bill printed Jul 17, 2026\); no public law from it through Dec 7, 2026\.$/);
  assert.equal(lawFact({ congress: 119, type: "hr", number: 1 }, "", s, at)?.text, "No public law from H.R. 1 (119th Congress) in GovInfo through Dec 7, 2026.");
});

test("no 'no law' answer while laws are still unread or the list was cut short", () => {
  const s = lawStore();
  s.laws.items.push({ congress: 119, number: 150, title: "Another Act", date: "2026-11-30", url: "", bills: null });
  assert.equal(lawFact({ congress: 119, type: "hr", number: 1 }, "", s, "2026-12-07T14:00:00Z"), null);
  assert.equal(lawFact({ congress: 119, type: "hr", number: 8552 }, "", s, "2026-12-07T14:00:00Z")?.kind, "settled");
  assert.equal(lawFact({ congress: 119, type: "hr", number: 1 }, "", lawStore(), "2026-12-07T14:00:00Z", false), null);
});

test("an act named only by its title is a possible match, never settled", () => {
  assert.equal(actName("Will the GENIUS Act become law by August?"), "genius act");
  assert.equal(actName("Will Trump sign the Veterans' Compensation Cost-of-Living Adjustment Act of 2026?"), "veterans' compensation cost-of-living adjustment act");
  assert.equal(actName("Will the Fed act?"), null);
  const s = lawStore();
  const f = lawFact(null, "Will the Veterans' Compensation Cost-of-Living Adjustment Act become law?", s, "2026-12-07T14:00:00Z");
  assert.equal(f?.kind, "possible");
  assert.match(f?.text ?? "", /^Possible match, not settled: Public Law 119-149/);
  assert.equal(lawFact(null, "Will the GENIUS Act be signed into law?", s, "2026-12-07T14:00:00Z")?.kind, "possible");
  assert.equal(lawFact(null, "Will the Nonexistent Widgets Act be signed into law?", s, "2026-12-07T14:00:00Z"), null);
});

// ------------------------------------------------------------------------------------------------ the bets reader

const q = (title: string, rules = "") => ({ venue: "kalshi", title, category: "Politics", closesAt: null, rules, outcomes: [] });

test("the bets reader: settlement facts and possible matches from the store only", async () => {
  let loads = 0;
  const store = storeWith([EO, EO2], ["2025-04-07", "2026-11-20", "2026-12-04"]);
  Object.assign(store.laws, lawStore().laws);
  store.laws.since = "2026-12-07T13:00:00.000Z";
  const reader = makeGovInfoReader(async () => {
    loads++;
    return { store, at: NOW };
  });
  const [eo] = await reader(q("Will Executive Order 14257 be revoked before 2027?"), NOW);
  assert.equal(eo.label, "Settlement fact (GovInfo)");
  assert.equal(eo.chance, undefined);
  assert.match(eo.value, /^GovInfo: EO 14257 signed Apr 2, 2025 \(90 FR 15041\)/);
  const [maybe] = await reader(q("Will Trump sign an executive order on critical minerals processing?"), NOW);
  assert.equal(maybe.label, "Possible match (GovInfo)");
  const [law] = await reader(q("Will H.R. 8552 be signed into law?"), NOW);
  assert.equal(law.label, "Settlement fact (GovInfo)");
  assert.match(law.value, /became Public Law 119-149/);
  const before = loads;
  assert.deepEqual(await reader(q("Will Bitcoin close above $100k?"), NOW), []);
  assert.equal(loads, before, "an unrelated question never reads the store");
});

test("digest: the newest issue's presidential documents and the Federal actions list", () => {
  const dpa: FrDoc = { id: "2026-24642", date: "2026-12-04", cls: "RULE", title: "Interior Priorities and Allocation System", agencies: ["DEPARTMENT OF THE INTERIOR"], cite: "91 FR 79526", url: "", topics: ["dpa"] };
  const sanc: FrDoc = { ...dpa, id: "x", topics: ["sanctions"] };
  const d = digestOf(storeWith([{ ...EO2, date: "2026-12-04" }, dpa, sanc], ["2026-12-03", "2026-12-04", "2026-12-08"]), "2026-12-07", null, null);
  assert.equal(d.today?.date, "2026-12-04"); // the issue dated tomorrow is not "today"
  assert.deepEqual(d.today?.docs.map((x) => x.pdNumber), [14390]);
  assert.deepEqual(d.federalActions.map((x) => x.id), ["2026-24000", "2026-24642"]);
});

// ------------------------------------------------------------------------------------------------ the collector

const KEY = "test-key-ZQ7v9WmK3pXy";

function fakeSql() {
  const kv = new Map<string, unknown>();
  const sql = (async (strings: TemplateStringsArray, ...vals: unknown[]) => {
    const text = strings.join("?");
    if (/^select value from kv where key = \?$/.test(text.trim())) return kv.has(String(vals[0])) ? [{ value: kv.get(String(vals[0])) }] : [];
    if (/^insert into kv/.test(text.trim())) {
      kv.set(String(vals[0]), JSON.parse(String(vals[1])));
      return [];
    }
    throw new Error(`unexpected sql: ${text}`);
  }) as unknown as NonNullable<GovInfoDeps["sql"]>;
  return { sql, kv };
}

function fakeFetch(opts: { refuseAt?: RegExp } = {}) {
  const calls: Array<{ url: string; headers: Record<string, string> }> = [];
  const f = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    calls.push({ url, headers: { ...((init?.headers as Record<string, string>) ?? {}) } });
    if (opts.refuseAt?.test(url)) return new Response('{"error":{"code":"OVER_RATE_LIMIT"}}', { status: 429 });
    if (url.includes("/collections/FR/")) return new Response(read("fr-collection.json"), { status: 200 });
    if (/\/packages\/FR-[\d-]+\/mods$/.test(url)) return new Response(read("fr-package-mods.xml"), { status: 200 });
    if (url.includes("/collections/PLAW/")) return new Response(read("plaw-collection.json"), { status: 200 });
    if (/\/packages\/PLAW-\w+\/mods$/.test(url)) return new Response(read("plaw-mods.xml"), { status: 200 });
    if (url.includes("/collections/BILLS/")) return new Response(JSON.stringify({ count: 1, nextPage: null, packages: [{ packageId: "BILLS-119hr8552enr", lastModified: "2026-11-20T00:00:00Z", dateIssued: "2026-11-18", docClass: "hr", title: "Veterans' Compensation Cost-of-Living Adjustment Act of 2026", congress: "119" }] }), { status: 200 });
    return new Response("", { status: 404 });
  }) as typeof fetch;
  return { f, calls };
}

function captureConsole<T>(run: () => Promise<T>): Promise<{ out: T; logged: string }> {
  const lines: string[] = [];
  const saved = { log: console.log, warn: console.warn, error: console.error, info: console.info };
  for (const k of Object.keys(saved) as Array<keyof typeof saved>) console[k] = (...a: unknown[]) => void lines.push(a.map(String).join(" "));
  return run()
    .then((out) => ({ out, logged: lines.join("\n") }))
    .finally(() => Object.assign(console, saved));
}

test("collector: reads with the key in a header only, stores the documents and laws, never logs or stores the key", async () => {
  process.env.DATA_GOV_API_KEY = KEY;
  try {
    const { sql, kv } = fakeSql();
    const { f, calls } = fakeFetch();
    const { out: note, logged } = await captureConsole(() => collectGovInfo({ sql, fetch: f, now: NOW, budgetMs: 20_000 }));
    assert.match(note, /^govinfo: FR 3 new issues \(\d+ documents kept, 1 left for the next run\), laws 3 \(3 records read\), enrolled bills 1$/);
    assert.ok(calls.length > 0 && calls.length <= 3 + 3 + 1 + 3, `${calls.length} requests`);
    for (const c of calls) {
      assert.ok(!c.url.includes(KEY), "no URL holds the key");
      assert.equal(c.headers["X-Api-Key"], KEY);
    }
    assert.ok(!note.includes(KEY) && !logged.includes(KEY));
    const stored = JSON.stringify([...kv.entries()]);
    assert.ok(!stored.includes(KEY), "nothing stored holds the key");
    const kept = kv.get(STORE_KEY) as { store: GovInfoStore; at: number };
    assert.equal(kept.at, NOW);
    assert.ok(kept.store.fr.docs.some((d) => d.pdNumber === 14257));
    assert.equal(kept.store.fr.pending?.length, 1);
    assert.deepEqual(kept.store.laws.items.find((l) => l.number === 149)?.bills?.[0], { type: "hr", number: 8552, primary: true });
    assert.equal(kept.store.enr.items.length, 1);
    // The next run within 2 hours asks nothing.
    const again = fakeFetch();
    assert.equal(await collectGovInfo({ sql, fetch: again.f, now: NOW + 30 * 60_000 }), "govinfo up to date");
    assert.equal(again.calls.length, 0);
    // A weekend asks nothing either.
    const sat = Date.parse("2026-12-12T15:00:00Z");
    assert.equal(newYorkDay(sat).weekday, false);
    assert.equal(await collectGovInfo({ sql, fetch: again.f, now: sat }), "govinfo waits for a weekday");
    assert.equal(again.calls.length, 0);
  } finally {
    delete process.env.DATA_GOV_API_KEY;
  }
});

test("collector: a 429 pauses the reader for a day, says so without the key, and asks nothing while paused", async () => {
  process.env.DATA_GOV_API_KEY = KEY;
  try {
    const { sql, kv } = fakeSql();
    const { f, calls } = fakeFetch({ refuseAt: /\/collections\/PLAW\// });
    const { out: note, logged } = await captureConsole(() => collectGovInfo({ sql, fetch: f, now: NOW, budgetMs: 20_000 }));
    assert.equal(note, "govinfo paused: GovInfo turned a request down (answer 429), not asked again for a day");
    assert.ok(!logged.includes(KEY));
    const pause = kv.get(PAUSE_KEY) as { status: number; until: string };
    assert.equal(pause.status, 429);
    assert.equal(pause.until, new Date(NOW + 86400_000).toISOString());
    assert.ok(!JSON.stringify([...kv.entries()]).includes(KEY));
    // No request reaches a host after the refusal, in this run (nothing after the PLAW list) or the next.
    const refusedAt = calls.findIndex((c) => c.url.includes("/collections/PLAW/"));
    assert.equal(refusedAt, calls.length - 1);
    const later = fakeFetch();
    const n2 = await collectGovInfo({ sql, fetch: later.f, now: NOW + 3 * 3600_000 });
    assert.match(n2, /^govinfo paused: GovInfo turned a request down \(answer 429\)/);
    assert.equal(later.calls.length, 0);
    // The FR documents read before the refusal are kept.
    assert.ok((kv.get(STORE_KEY) as { store: GovInfoStore }).store.fr.docs.length > 0);
  } finally {
    delete process.env.DATA_GOV_API_KEY;
  }
});

test("collector and reader: with no key nothing is asked and nothing is read", async () => {
  delete process.env.DATA_GOV_API_KEY;
  const { f, calls } = fakeFetch();
  const { sql } = fakeSql();
  assert.equal(await collectGovInfo({ sql, fetch: f, now: NOW }), "govinfo: switched off (no api.data.gov key set)");
  assert.equal(calls.length, 0);
  const reader = (await import("./govinfo.server.ts")).default;
  assert.deepEqual(await reader(q("Will Executive Order 14257 be revoked?"), NOW), []);
});
