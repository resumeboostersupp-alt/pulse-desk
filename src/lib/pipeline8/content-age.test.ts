// pipeline8: a source that answers on time with an old figure is named; the ordinary lag of each source is not.
import assert from "node:assert/strict";
import { test } from "node:test";
import { aliasImports, DB_STUB, migratedDb } from "../test-pglite.ts";
import { runMonitors, type MonitorInputs } from "../feed-monitors.ts";
import { CONTENT_RULES, CONTENT_SQL, contentFindings, dayOf, type ContentRow } from "./content-age.ts";
import { SECTION_KEYS } from "../macro-extra.server.ts";
import { ratesSections } from "../rates-extra.server.ts";
import { feedMaxAgeHours } from "../source-watch.ts";

aliasImports({ "@/lib/db": DB_STUB });

// The newest date inside each feed as the site held them on 2026-12-20 at 20:01 UTC, every one marked fresh.
const NOW = Date.parse("2026-12-20T20:01:00Z");
const HELD: Record<string, string> = {
  "macro-extra:claims": "2026-11-21", "macro-extra:auctions": "2026-10-15", "macro-extra:mortgage": "2026-12-17", "macro-extra:yields": "2026-12-18", "macro-extra:tsa": "2026-12-17", "feed:macro-tsy-curve": "2026-12-18",
  "feed:macro-cftc-tff": "2026-12-16", "feed:commod-cftc": "2026-12-16", "feed:sweep-h10": "2026-12-11", "feed:sweep-treasury-fx": "2026-09-30", "feed:sweep-dts-taxes": "2026-12-17", "feed:sweep-nyfed-pd": "2026-12-09",
  "feed:sweep-usdm": "2026-12-15", "feed:sweep-eia930": "2026-12-17", "feed:eia-weekly": "2026-12-11", "feed:chicagofed": "2026-12-11", "feed:tftc-etf-flows": "2026-12-18", "feed:atlanta-mpt": "2026-12-17", "feed:fed-path": "2026-12-17",
  "feed:commod-pink": "2026-11", "feed:census-currentdata": "2026-11", "feed:sweep-bls-extras": "2026-11", "feed:sweep2-umich": "2026-12", "feed:sweep2-interest": "2026-11-30", "feed:oecd-macro": "2026-11", "market-wide:ofr-fsi": "2026-12-16", "rates-extra:nyfed-secured": "2026-12-17",
};
const rows = (h: Record<string, string>): ContentRow[] => Object.entries(h).map(([key, date]) => ({ key, date }));

test("of the feeds marked fresh on 2026-12-20, two held old figures, and only those two are named", () => {
  assert.deepEqual(CONTENT_RULES.map((r) => r.key).sort(), Object.keys(HELD).sort());
  const f = contentFindings(rows(HELD), NOW);
  assert.equal(f.length, CONTENT_RULES.length);
  assert.deepEqual(f.filter((x) => x.level === "amber").map((x) => [x.key, x.days]), [["macro-extra:claims", 29], ["macro-extra:auctions", 66]]);
  assert.match(f[0].text, /newest figure is for 2026-11-21, 29 days ago/);
});

test("the longest ordinary wait passes: each weekly and monthly source the day before its next figure", () => {
  const late: Array<[string, string, string]> = [
    ["macro-extra:claims", "2026-12-05", "2026-12-17"], ["feed:macro-cftc-tff", "2026-12-15", "2026-12-27"], ["feed:sweep-h10", "2026-12-11", "2026-12-21"], ["feed:census-currentdata", "2026-11", "2027-01-15"],
    ["feed:commod-pink", "2026-11", "2027-01-05"], ["feed:sweep2-umich", "2026-11", "2026-12-11"], ["feed:sweep2-interest", "2026-11-30", "2027-01-08"], ["feed:sweep-treasury-fx", "2026-09-30", "2027-01-10"], ["feed:macro-tsy-curve", "2026-12-23", "2026-12-28"],
  ];
  for (const [key, date, at] of late) assert.equal(contentFindings([{ key, date }], Date.parse(`${at}T12:00:00Z`))[0].level, "green", `${key} ${date} on ${at}`);
});

test("an empty row is not a finding, data without its date is; a month is read as its first day", () => {
  assert.deepEqual([dayOf("2026-11"), dayOf("2026-12-18T21:59:59Z"), dayOf("Nov 2026"), dayOf(null)], ["2026-11-01", "2026-12-18", null, null]);
  assert.deepEqual(contentFindings([{ key: "feed:eia-weekly", date: null, held: false }], NOW), []);
  assert.match(contentFindings([{ key: "feed:eia-weekly", date: null, held: true }], NOW)[0].text, /its age is not checked/);
});

test("the monitors carry it, from one query over the kept rows; every rule names a row the site keeps", async () => {
  const base: MonitorInputs = { now: NOW, shapes: [], previousShapes: {}, treasury: null, fredDgs10: null, coinbaseBtc: null, krakenBtc: null, deribitOi: [], bitfinexOi: [], kp: null };
  assert.deepEqual(runMonitors({ ...base, content: rows(HELD) }).findings.filter((f) => f.level === "amber").map((f) => [f.kind, f.feed]), [["content", "macro-extra:claims"], ["content", "macro-extra:auctions"]]);
  const sql = await migratedDb();
  await sql.query("insert into kv (key, value, at) values ('macro-extra:claims', $1::jsonb, now()), ('feed:sweep-h10', $2::jsonb, now()), ('feed:eia-weekly', '{\"at\":1,\"data\":null}'::jsonb, now())", [JSON.stringify({ v: 1, data: { weeks: [{ weekEnded: "2026-11-21" }, { weekEnded: "2026-11-14" }] } }), JSON.stringify({ at: 1, data: { dates: ["2026-12-07", "2026-12-11"] } })]);
  const got = await sql.query<ContentRow>(CONTENT_SQL, [CONTENT_RULES.map((r) => r.key), CONTENT_RULES.map((r) => r.path)]);
  assert.deepEqual(got.sort((a, b) => a.key.localeCompare(b.key)), [{ key: "feed:eia-weekly", date: null, held: false }, { key: "feed:sweep-h10", date: "2026-12-11", held: true }, { key: "macro-extra:claims", date: "2026-11-21", held: true }]);
  for (const r of CONTENT_RULES) {
    const [family, id] = r.key.split(":");
    if (family === "feed") assert.ok(feedMaxAgeHours(r.key) != null, r.key);
    if (family === "macro-extra") assert.ok((SECTION_KEYS as readonly string[]).includes(id), r.key);
    if (family === "rates-extra") assert.ok(Object.values(ratesSections).some((s) => s.id === id), r.key);
  }
});
