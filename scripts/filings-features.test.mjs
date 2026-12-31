// The filings feature job against a fake site on localhost (no outside host): facts first, then documents; the
// year-earlier match from the state folder; events; changed sentences; everything posted back in the fl1 shape.
//
//   node --test scripts/filings-features.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, utimesSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gzipSync } from "node:zlib";

const RISK_2024 = "Item 1A. Risk Factors\n" + "Competition from much larger rivals could hurt our sales in every market we serve. ".repeat(3) + "We depend on a small number of suppliers for the key parts in our products.";
const RISK_2025 = "Item 1A. Risk Factors\n" + "Competition from much larger rivals could hurt our sales in every market we serve. ".repeat(3) + "New tariffs on imported components could raise our costs sharply in the coming year.";
const tenK = (risk, extra = "") => ["PART I", "Item 1. Business", "We make widgets for factories around the world. ".repeat(6), risk, "Item 7. Management's Discussion and Analysis", "Revenue rose because more factories bought widgets this year. ".repeat(5), extra].join("\n");

const DOCS = [
  { accession: "0000001234-24-000005", cik: "1234", symbol: "ACME", form: "10-K", kind: "periodic", filed: "2024-02-21", accepted_at: "2024-02-21T22:00:00.000Z", report_date: "2023-12-31", items: "", doc: "a.htm", text: tenK(RISK_2024) },
  { accession: "0000001234-25-000010", cik: "1234", symbol: "ACME", form: "10-K", kind: "periodic", filed: "2025-02-20", accepted_at: "2025-02-20T21:31:00.000Z", report_date: "2024-12-31", items: "", doc: "b.htm", text: tenK(RISK_2025, "These conditions raise substantial doubt about our ability to continue as a going concern.") },
  { accession: "0000001234-25-000011", cik: "1234", symbol: "ACME", form: "8-K", kind: "pr", filed: "2025-02-20", accepted_at: "2025-02-20T21:05:00.000Z", report_date: null, items: "2.02,9.01", doc: "ex99.htm", text: "Acme raised its full-year revenue guidance to $50 million." },
  { accession: "0000001234-25-000012", cik: "1234", symbol: "ACME", form: "NT 10-Q", kind: "event", filed: "2025-05-12", accepted_at: "2025-05-12T20:00:00.000Z", report_date: null, items: "", doc: null, text: null },
];
const FACTS = { cik: "1234", symbol: "ACME", history: true, compact: { assets: { Assets: [["", "2023-12-31", 1000, "0000001234-24-000005", "2024-02-21"], ["", "2024-12-31", 1200, "0000001234-25-000010", "2025-02-20"]] } }, filings: [{ accession: "0000001234-25-000010", form: "10-K", filed: "2025-02-20", accepted_at: "2025-02-20T21:31:00.000Z", report_date: "2024-12-31" }] };

// earn2: a new yearly report of a company whose back years are unread, with last year's paper sent beside it.
const NEW = [
  { ...DOCS[0], accession: "0000009999-25-000001", cik: "9999", symbol: "BOLT", filed: "2025-02-21", compareOnly: true },
  { ...DOCS[1], accession: "0000009999-26-000001", cik: "9999", symbol: "BOLT", filed: "2026-02-20", accepted_at: "2026-02-20T21:31:00.000Z", early: true, text: `${DOCS[1].text}\nWe compete with Walmart Inc. in two states.` },
];

test("the job: new papers first, then facts, documents, the year-earlier match, events and changes are posted back", async () => {
  const posted = [], order = [];
  let docsCalls = 0;
  const gz = (head, rows) => gzipSync(Buffer.from([JSON.stringify(head), ...rows.map((r) => JSON.stringify(r))].join("\n") + "\n"));
  const server = createServer((req, res) => {
    assert.equal(req.headers.authorization, "Bearer test-secret");
    const url = new URL(req.url, "http://x");
    if (req.method === "POST") {
      let body = "";
      req.on("data", (c) => (body += c));
      req.on("end", () => {
        posted.push(JSON.parse(body));
        res.setHeader("content-type", "application/json");
        res.end(JSON.stringify({ ok: true, features: 1, events: 0, docs: 0 }));
      });
      return;
    }
    res.setHeader("content-type", "application/gzip");
    if (url.searchParams.get("filings") === "new") {
      order.push("new");
      if (order.length > 1) return res.end(gz({ summary: true, served: 0, left: 0, requests: 0, stop: "no new paper waiting" }, []));
      return res.end(gz({ summary: true, served: 1, left: 1, requests: 4, stop: "out of time" }, NEW));
    }
    order.push(url.searchParams.get("filings"));
    if (url.searchParams.get("filings") === "facts") return res.end(gz({ summary: true, served: 2, stop: "done" }, [{ ...FACTS, sales: { OperatingLeaseLeaseIncome: [["2024-01-01", "2024-12-31", 77, "", "2025-02-20"]] } }, { ...FACTS, cik: "5", compact: {}, filings: [] }]));
    docsCalls++;
    res.end(gz({ summary: true, served: docsCalls === 1 ? DOCS.length : 0, stop: "x" }, docsCalls === 1 ? DOCS : []));
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const port = server.address().port;
  const state = mkdtempSync(join(tmpdir(), "filings-state-"));
  const code = await new Promise((resolve) => {
    const p = spawn(process.execPath, ["--experimental-strip-types", "scripts/filings-features.mjs"], { env: { ...process.env, CRON_SECRET: "test-secret", SITE_BASE: `http://127.0.0.1:${port}`, FILINGS_STATE: state, FILINGS_TEST_MINUTE: "3", FILINGS_TEST_TODAY: "2025-06-01", GITHUB_STEP_SUMMARY: "" }, stdio: ["ignore", "pipe", "pipe"] });
    let err = "";
    p.stderr.on("data", (c) => (err += c));
    p.on("exit", (c) => (c ? (console.error(err), resolve(c)) : resolve(c)));
  });
  server.close();
  assert.equal(code, 0);
  const all = (k) => posted.flatMap((b) => b[k]);
  // earn2: new papers are asked for until none waits, then the rest. Last year's paper gives the new one its changed
  // sentences and is not stored again; no warning is made ahead of the company's own order, and its state stays empty.
  assert.deepEqual(order.slice(0, 4), ["new", "new", "facts", "docs"]);
  const bolt = (k) => all(k).filter((x) => String(x.accession).startsWith("0000009999"));
  assert.deepEqual(bolt("docs"), [{ accession: "0000009999-26-000001", status: "done", note: "read ahead of its turn" }]);
  assert.deepEqual(bolt("changes").find((c) => c.section === "1A").added, ["New tariffs on imported components could raise our costs sharply in the coming year."]);
  assert.equal(bolt("events").length, 0);
  // earn13: a sentence that names another listed company goes along, also from a report read ahead of its turn; never from last year's
  assert.deepEqual(all("names"), [{ accession: "0000009999-26-000001", cik: "9999", form: "10-K", filed: "2026-02-20", found: 1, said: [["Walmart", ["WMT"], "We compete with Walmart Inc. in two states."]] }]);
  assert.deepEqual([...new Set(bolt("features").map((f) => f.accession))], ["0000009999-26-000001"]);
  assert.ok(posted.every((b) => b.version === "fl1"));
  // buys2: the figures day by day, in the fh1 shape, because the site asked for them
  assert.deepEqual(all("history").map((h) => [h.cik, h.v, h.rows.map((r) => r[0])]), [["1234", "fh1", ["2025-02-20"]], ["5", "fh1", []]], "a company with nothing to keep is sent as empty, so it is not asked for ever");
  assert.equal(all("history")[0].rows[0][4].OperatingLeaseLeaseIncome, 77, "buys10: the sales headings the site sent are kept in the fifth value");
  const feats = all("features");
  const xb = feats.find((f) => f.accession === "0000001234-25-000010" && "asset_growth" in f.f);
  assert.ok(xb && Math.abs(xb.f.asset_growth - 0.2) < 1e-9, "the XBRL measure at the filing");
  const k25 = feats.find((f) => f.accession === "0000001234-25-000010" && "sim_doc_yoy" in f.f);
  assert.ok(k25.f.sim_doc_yoy > 0.5 && k25.f.sim_doc_yoy < 1, String(k25.f.sim_doc_yoy));
  assert.ok(k25.f.sim_rf_yoy < 1);
  assert.equal(k25.f.gc, 1);
  assert.equal(k25.entry_session, "2025-02-21", "accepted 16:31 New York: the next open");
  const k24 = feats.find((f) => f.accession === "0000001234-24-000005" && "words_doc" in f.f);
  assert.equal(k24.f.sim_doc_yoy, undefined, "the first paper has no year-earlier match");
  assert.equal(feats.find((f) => f.accession === "0000001234-25-000011").f.guidance, "RAISED");
  assert.deepEqual(all("events").map((e) => e.arm).sort(), ["GC_NEW", "LATE"]);
  const ch = all("changes").find((c) => c.section === "1A" && c.accession.startsWith("0000001234"));
  assert.deepEqual(ch.added, ["New tariffs on imported components could raise our costs sharply in the coming year."]);
  assert.equal(all("docs").filter((d) => d.status === "done" && !d.note).length, 4);
});

// owneryes (2026-12-14; register 2026-12-14-filings-f1-tone): the word lists come from the authors' page at run time (a
// fake page and download here; a made-up five-word list, not the authors'), and tone features are posted.
test("tone: the dictionary is fetched from the page's link, cached in the state folder, and tone features are posted", async () => {
  const posted = [];
  let docsCalls = 0;
  let pageAsks = 0;
  const FAKE = ["Word,Seq_num,Negative,Positive,Uncertainty,Litigious,Constraining", "TARIFFS,1,2009,0,0,0,0", "DOUBT,2,2009,0,2009,0,0", "RAISED,3,0,2009,0,0,0", "ROSE,4,0,2009,0,0,0", "COSTS,5,-2018,0,0,0,0"].join("\n");
  const gz = (head, rows) => gzipSync(Buffer.from([JSON.stringify(head), ...rows.map((r) => JSON.stringify(r))].join("\n") + "\n"));
  const server = createServer((req, res) => {
    const url = new URL(req.url, "http://x");
    if (url.pathname === "/lm-page") {
      pageAsks++;
      return res.end(`<a href="https://drive.google.com/file/d/FAKEfakeFAKEfake_0123456/view">Loughran-McDonald_MasterDictionary_1993-2025.csv</a>`);
    }
    if (url.pathname === "/lm-dl") {
      assert.equal(url.searchParams.get("id"), "FAKEfakeFAKEfake_0123456");
      return res.end(FAKE);
    }
    assert.equal(req.headers.authorization, "Bearer test-secret");
    if (req.method === "POST") {
      let body = "";
      req.on("data", (c) => (body += c));
      req.on("end", () => {
        posted.push(JSON.parse(body));
        res.setHeader("content-type", "application/json");
        res.end(JSON.stringify({ ok: true, features: 1, events: 0, docs: 0 }));
      });
      return;
    }
    res.setHeader("content-type", "application/gzip");
    if (url.searchParams.get("filings") === "facts") return res.end(gz({ summary: true, served: 0, stop: "done" }, []));
    docsCalls++;
    res.end(gz({ summary: true, served: docsCalls === 1 ? DOCS.length : 0, stop: "x" }, docsCalls === 1 ? DOCS : []));
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const port = server.address().port;
  const state = mkdtempSync(join(tmpdir(), "filings-state-"));
  const run = () =>
    new Promise((resolve) => {
      const p = spawn(process.execPath, ["--experimental-strip-types", "scripts/filings-features.mjs"], { env: { ...process.env, CRON_SECRET: "test-secret", SITE_BASE: `http://127.0.0.1:${port}`, FILINGS_STATE: state, FILINGS_TEST_MINUTE: "3", FILINGS_TEST_TODAY: "2025-06-01", GITHUB_STEP_SUMMARY: "", LM_SOURCE_PAGE: `http://127.0.0.1:${port}/lm-page`, LM_DOWNLOAD_BASE: `http://127.0.0.1:${port}/lm-dl` }, stdio: ["ignore", "pipe", "pipe"] });
      let err = "";
      p.stderr.on("data", (c) => (err += c));
      p.on("exit", (c) => (c ? (console.error(err), resolve(c)) : resolve(c)));
    });
  assert.equal(await run(), 0);
  const feats = posted.flatMap((b) => b.features);
  const k25 = feats.find((x) => x.accession === "0000001234-25-000010")?.f;
  const k24 = feats.find((x) => x.accession === "0000001234-24-000005")?.f;
  assert.ok(k24 && k24.tone_doc_neg === 0, "no negative word in the 2024 paper");
  assert.ok(k25 && k25.tone_doc_neg > 0, "'tariffs' and 'doubt' are negative in the 2025 paper");
  assert.ok(k25.tone_doc_unc > 0);
  assert.equal(k25.tone_neg_chg, k25.tone_doc_neg, "the change is against the year-earlier paper");
  assert.ok(k25.tone_mdna_pos > 0, "'rose' in the MD&A");
  const pr = feats.find((x) => x.accession === "0000001234-25-000011")?.f;
  assert.equal(pr.pr_net_tone, 1, "'raised' only: wholly positive");
  assert.ok(existsSync(join(state, ".lm-dict.csv")), "cached in the state folder (the Actions cache), not the checkout");
  // A second run reads the cached copy and asks the page nothing. The copy's file time is set from this process's
  // clock, so the 30-day age check reads one clock even when the time-bomb guard moves Date.now() but not the file
  // system's times (ops1, 2026-12-19).
  utimesSync(join(state, ".lm-dict.csv"), new Date(), new Date());
  posted.length = 0;
  docsCalls = 0;
  assert.equal(await run(), 0);
  server.close();
  assert.equal(pageAsks, 1);
});
