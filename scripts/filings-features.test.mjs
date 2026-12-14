// The filings feature job against a fake site on localhost (no outside host): facts first, then documents; the
// year-earlier match from the state folder; events; changed sentences; everything posted back in the fl1 shape.
//
//   node --test scripts/filings-features.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { spawn } from "node:child_process";
import { mkdtempSync } from "node:fs";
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
const FACTS = { cik: "1234", symbol: "ACME", compact: { assets: { Assets: [["", "2023-12-31", 1000, "0000001234-24-000005", "2024-02-21"], ["", "2024-12-31", 1200, "0000001234-25-000010", "2025-02-20"]] } }, filings: [{ accession: "0000001234-25-000010", form: "10-K", filed: "2025-02-20", accepted_at: "2025-02-20T21:31:00.000Z", report_date: "2024-12-31" }] };

test("the job: facts, documents, the year-earlier match, events and changes are posted back", async () => {
  const posted = [];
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
    if (url.searchParams.get("filings") === "facts") return res.end(gz({ summary: true, served: 1, stop: "done" }, [FACTS]));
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
  assert.ok(posted.every((b) => b.version === "fl1"));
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
  const ch = all("changes").find((c) => c.section === "1A");
  assert.deepEqual(ch.added, ["New tariffs on imported components could raise our costs sharply in the coming year."]);
  assert.equal(all("docs").filter((d) => d.status === "done").length, 4);
});
