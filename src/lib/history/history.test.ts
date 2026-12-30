import { paperOf } from "../rise/papers-kinds.ts";
import { wanted } from "../filings/new.ts";
import assert from "node:assert/strict";
import { test } from "node:test";
import { nyToUtc } from "../halts.ts";
import { acceptedAt, digestFilings, filedWhen, ftdFiles, insiderRows, parseFtd, reactionSession } from "./digest.ts";
import { describeHalts, scorePart, signTestP } from "./studies.ts";
import { sizeRows } from "../data-status/run.server.ts";

const SUBMISSIONS = {
  cik: "320193",
  filings: {
    recent: {
      accessionNumber: ["0000320193-24-000123", "0000320193-24-000120", "0001140361-24-000001", "0000320193-18-000001", "bad"],
      filingDate: ["2024-11-01", "2024-10-31", "2024-10-30", "2018-02-01", "2024-10-01"],
      reportDate: ["2024-10-31", "", "2024-10-28", "", ""],
      acceptanceDateTime: ["2024-10-31T16:30:12.000Z", "2024-10-31T06:01:00.000Z", "2024-10-30T18:00:00.000Z", "2018-02-01T08:00:00.000Z", ""],
      form: ["8-K", "DEF 14A", "4", "8-K", "8-K"],
      items: ["2.02,9.01", "", "", "2.02", ""],
      primaryDocument: ["aapl-20241031.htm", "x.htm", "xslF345X05/wk-form4.xml", "a.htm", "b.htm"],
    },
  },
};

test("the filing list: kept forms since 2019 only; the acceptance time read as the UTC it says it is", () => {
  const rows = digestFilings("0000320193", SUBMISSIONS);
  assert.deepEqual(rows.map((r) => [r.accession, r.form, r.items]), [["0000320193-24-000123", "8-K", "2.02,9.01"], ["0001140361-24-000001", "4", ""]]);
  assert.equal(rows[0].cik, "320193");
  // 12:30:12 in New York on 31 October 2024 (filings/clock.test.ts holds the hours and both clock changes).
  assert.equal(rows[0].accepted_at, "2024-10-31T16:30:12.000Z");
  assert.equal(rows[0].accepted_raw, "2024-10-31T16:30:12.000Z");
  assert.equal(acceptedAt("nonsense"), null);
  assert.deepEqual(digestFilings("1", null), []);
});

test("the filing list keeps takeover papers from the lists already read, first papers only (rise9)", () => {
  const kept = ["425", "S-4", "F-4", "DEFM14A", "PREM14A", "DEFM14C", "PREM14C", "SC TO-I", "SC TO-T", "SC TO-C", "SC 14D9", "SC 13E3"], forms = [...kept, "S-4/A", "SC TO-T/A", "SC 14D9/A", "DEF 14A", "DEFA14A", "S-8", "S-4 POS"];
  const json = { filings: { recent: {
    accessionNumber: forms.map((_, i) => `0000000002-26-${String(i).padStart(6, "0")}`),
    filingDate: forms.map(() => "2026-06-02"), reportDate: forms.map(() => ""), acceptanceDateTime: forms.map(() => "2026-06-02T16:30:00.000Z"),
    form: forms, items: forms.map(() => ""), primaryDocument: forms.map(() => "a.htm"),
  } } };
  assert.deepEqual(digestFilings("2", json).map((r) => r.form), kept);
  // the study's own kind reads every one of them
  assert.ok(kept.every((f) => paperOf(f) === "takeover-paper"));
  // and none is looked for by the same-day reader: that would ask for one more list a paper
  assert.ok(kept.every((f) => !wanted(f)));
});

test("the filing list keeps Form D and the Schedule 13D/13G form names EDGAR has used since December 2024 (smalldeals)", () => {
  const forms = ["D", "D/A", "SCHEDULE 13D", "SCHEDULE 13D/A", "SCHEDULE 13G", "SCHEDULE 13G/A", "SC 13D", "F-1", "F-3", "DEF 14A", "S-8"];
  const json = { filings: { recent: {
    accessionNumber: forms.map((_, i) => `0000000001-25-${String(i).padStart(6, "0")}`),
    filingDate: forms.map(() => "2025-06-02"), reportDate: forms.map(() => ""), acceptanceDateTime: forms.map(() => "2025-06-02T16:30:00.000Z"),
    form: forms, items: forms.map(() => ""), primaryDocument: forms.map(() => "primary_doc.xml"),
  } } };
  assert.deepEqual(digestFilings("1", json).map((r) => r.form), ["D", "D/A", "SCHEDULE 13D", "SCHEDULE 13D/A", "SCHEDULE 13G", "SCHEDULE 13G/A", "SC 13D", "F-1", "F-3"]);
});

test("the reaction session: before the close it is that day; after the close, a weekend or a holiday, the next session", () => {
  const ny = (s: string) => Date.parse(nyToUtc(s.slice(0, 10), s.slice(11))!);
  assert.equal(reactionSession(ny("2024-10-31T08:00:00")), "2024-10-31");
  assert.equal(filedWhen(ny("2024-10-31T08:00:00")), "before open");
  assert.equal(reactionSession(ny("2024-10-31T12:00:00")), "2024-10-31");
  assert.equal(filedWhen(ny("2024-10-31T12:00:00")), "during session");
  assert.equal(reactionSession(ny("2024-10-31T16:30:00")), "2024-11-01");
  assert.equal(filedWhen(ny("2024-10-31T16:30:00")), "after close");
  assert.equal(reactionSession(ny("2024-11-01T17:00:00")), "2024-11-04", "Friday after the close: Monday");
  assert.equal(reactionSession(ny("2024-11-28T09:00:00")), "2024-11-29", "Thanksgiving: the next session");
  assert.equal(reactionSession(ny("2024-11-29T13:30:00")), "2024-12-02", "after a half day's 1 p.m. close");
});

test("Form 4 rows: one per transaction; an unreadable filing gives none", () => {
  const doc = { owners: [{ name: "Jane Doe", isDirector: true, isOfficer: true, isTenPercentOwner: false, officerTitle: "CFO" }], plan: true, periodOfReport: "2024-10-28", transactions: [
    { date: "2024-10-28", code: "S", security: "Common", shares: 1000, price: 10.5, acquired: false, ownedAfter: 5000, direct: true },
    { date: "2024-10-28", code: "P", security: "Common", shares: 10, price: 10, acquired: true, ownedAfter: 5010, direct: false },
  ] };
  const rows = insiderRows("ABC", "0000000042", [{ accession: "A-1", filed: "2024-10-30", reportDate: null, doc: "x.xml", styled: null }], { "A-1": doc, "A-2": null });
  assert.equal(rows.length, 2);
  assert.deepEqual([rows[0].seq, rows[0].cik, rows[0].filed, rows[0].role, rows[1].code], [0, "42", "2024-10-30", "director, CFO", "P"]);
});

test("fails to deliver: the file names, and the parser finds its columns by name", () => {
  assert.deepEqual(ftdFiles("2026-12-13", 2), ["cnsfails202611b", "cnsfails202611a", "cnsfails202610b", "cnsfails202610a"]);
  assert.deepEqual(ftdFiles("2026-01-05", 1), ["cnsfails202512b", "cnsfails202512a"]);
  const text = "SETTLEMENT DATE|CUSIP|SYMBOL|QUANTITY (FAILS)|DESCRIPTION|PRICE\n20241101|037833100|AAPL|12345|APPLE INC|222.91\n20241101|084670702|BRK.B|50|BERKSHIRE|.\nbad line\nTrailer record count 3\n";
  const all = parseFtd(text);
  assert.deepEqual(all.rows.map((r) => [r.settle_day, r.symbol, r.quantity, r.price]), [["2024-11-01", "AAPL", 12345, 222.91], ["2024-11-01", "BRK.B", 50, null]]);
  assert.equal(all.skipped, 2);
  assert.equal(parseFtd(text, (s) => s === "AAPL").rows.length, 1);
  assert.equal(parseFtd("A|B\n1|2").rows.length, 0, "a file without the expected header gives nothing");
});

test("J1 scoring: the sign test, the thresholds, and 'not judged' below the minimum", () => {
  assert.ok(Math.abs(signTestP(5, 10) - 1) < 1e-9);
  assert.ok(signTestP(240, 300) < 1e-20);
  assert.ok(Math.abs(signTestP(0, 5) - 0.0625) < 1e-9);
  const strong = Array.from({ length: 400 }, (_, i) => (i % 4 === 0 ? -0.01 : 0.03));
  assert.equal(scorePart(strong, 300).passes, true);
  assert.equal(scorePart(strong.slice(0, 100), 300).passes, null);
  const flat = Array.from({ length: 400 }, (_, i) => (i % 2 ? 0.01 : -0.01));
  assert.equal(scorePart(flat, 300).passes, false);
});

test("J5 description: groups by the published code list; percentiles only from 30 halts", () => {
  const rows = [...Array.from({ length: 40 }, (_, i) => ({ code: "LUDP", rel: (i - 20) / 100 })), { code: "T1", rel: 0.2 }, { code: "T1", rel: null }];
  const g = describeHalts(rows);
  const news = g.find((x) => x.group === "news")!;
  assert.deepEqual([news.n, news.noClose, news.median], [2, 1, null]);
  assert.ok(g[0].n === 40 && g[0].median != null);
});

test("store sizes: summed per dataset, biggest first, with the bar-store projection", () => {
  const rows = sizeRows(new Map([["marketstack_bars", 100 * 1024 * 1024], ["screen_days", 50 * 1024 * 1024]]), { marketstack: { stored: 100, target: 400 } });
  assert.equal(rows[0].name.includes("Marketstack"), true);
  assert.match(rows[0].projected ?? "", /about 400 MB when all 400/);
  assert.equal(rows[0].size, "100 MB");
  assert.match(rows.find((r) => r.bytes === 0)!.size, /kB/);
});
