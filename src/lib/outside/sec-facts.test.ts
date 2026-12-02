import { test } from "node:test";
import assert from "node:assert/strict";
import { SecRefused, fetchCompanyFacts, fetchTickers, parseCompanyFacts, parseTickers, secView } from "./sec-facts.ts";
import { businessNote } from "../business-note.ts";

const fact = (start: string, end: string, val: number, form: string, filed: string) => ({ start, end, val, form, filed, fp: "Q" });
// Quarters and year-to-date totals as a company files them; the fourth quarter only appears inside the full year.
const FACTS = {
  facts: {
    "us-gaap": {
      SalesRevenueNet: { units: { USD: [fact("2019-01-01", "2019-03-31", 1e6, "10-Q", "2019-05-01")] } },
      Revenues: {
        units: {
          USD: [
            fact("2025-01-01", "2025-03-31", 9e6, "10-Q", "2025-05-08"),
            fact("2025-04-01", "2025-06-30", 10e6, "10-Q", "2025-08-07"),
            fact("2025-01-01", "2025-06-30", 19e6, "10-Q", "2025-08-07"),
            fact("2025-07-01", "2025-09-30", 10e6, "10-Q", "2025-11-06"),
            fact("2025-01-01", "2025-09-30", 29e6, "10-Q", "2025-11-06"),
            fact("2025-01-01", "2025-12-31", 41e6, "10-K", "2026-03-10"),
            fact("2026-01-01", "2026-03-31", 11e6, "10-Q", "2026-05-07"),
            fact("2026-04-01", "2026-06-30", 11.5e6, "10-Q", "2026-08-06"),
            fact("2026-07-01", "2026-09-30", 12.5e6, "10-Q", "2026-11-05"),
            fact("2026-07-01", "2026-09-30", 12.5e6, "10-Q", "2027-11-04"),
            fact("2026-07-01", "2026-09-30", 99e6, "8-K", "2026-11-01"),
          ],
        },
      },
    },
  },
};
const DAY = "2026-12-02";

test("ticker list: ten-digit CIKs, only the wanted tickers", () => {
  const json = { "0": { cik_str: 320193, ticker: "AAPL", title: "Apple Inc." }, "1": { cik_str: 1326801, ticker: "META", title: "Meta" }, "2": { ticker: "BAD" } };
  assert.deepEqual(parseTickers(json), { AAPL: "0000320193", META: "0001326801" });
  assert.deepEqual(parseTickers(json, new Set(["META"])), { META: "0001326801" });
  assert.deepEqual(parseTickers(null), {});
});

test("company facts: three-month figures, the fourth quarter from the year, the newest tag, the first filing date", () => {
  const f = parseCompanyFacts(FACTS);
  assert.equal(f.tag, "Revenues");
  assert.deepEqual(f.quarters.map((q) => [q.end, q.val]), [["2025-03-31", 9e6], ["2025-06-30", 10e6], ["2025-09-30", 10e6], ["2025-12-31", 12e6], ["2026-03-31", 11e6], ["2026-06-30", 11.5e6], ["2026-09-30", 12.5e6]]);
  assert.equal(f.filed, "2026-11-05");
  assert.deepEqual(parseCompanyFacts({}), { quarters: [], filed: null, tag: null });
  const v = secView(f, DAY)!;
  assert.equal(v.end, "2026-09-30");
  assert.equal(v.yearAgo, 10e6);
  assert.ok(Math.abs((v.yoy ?? 0) - 0.25) < 1e-12);
  assert.equal(secView(f, "2026-07-15")!.end, "2026-06-30");
});

test("no contact set means no request; a 403 is a refusal", async () => {
  const before = process.env.SEC_CONTACT;
  let calls = 0;
  const fake = (status: number, body: unknown) => (async () => { calls++; return new Response(JSON.stringify(body), { status }); }) as unknown as typeof fetch;
  try {
    delete process.env.SEC_CONTACT;
    assert.equal(await fetchCompanyFacts("0000320193", fake(200, FACTS)), null);
    assert.equal(await fetchTickers(new Set(["AAPL"]), fake(200, {})), null);
    assert.equal(calls, 0);
    process.env.SEC_CONTACT = "Test Reader reader@example.com";
    assert.equal((await fetchCompanyFacts("0000320193", fake(200, FACTS)))?.quarters.length, 7);
    assert.equal(await fetchCompanyFacts("0000320193", fake(404, {})), null);
    await assert.rejects(fetchCompanyFacts("0000320193", fake(403, {})), (e) => e instanceof SecRefused);
  } finally {
    if (before === undefined) delete process.env.SEC_CONTACT;
    else process.env.SEC_CONTACT = before;
  }
});

const q = (end: string, millions: number) => ({ end, revenue: { lo: millions * 1e6, hi: millions * 1e6 }, exact: true });
const nasdaq = (latest: number) => ({ readAt: "2026-12-02T21:00:00Z", status: "ok" as const, figures: { quarters: [q("2025-09-30", 10), q("2025-12-31", 12), q("2026-03-31", 11), q("2026-06-30", 11.5), q("2026-09-30", latest)], balance: null, unitsChecked: null, problem: null } });
const note = (stored: ReturnType<typeof nasdaq> | null, sec?: ReturnType<typeof parseCompanyFacts> | null) => businessNote({ symbol: "X", day: DAY, market: null, stored, news: null, ...(sec !== undefined ? { sec } : {}) });

test("business note: a matching SEC figure is said to match", () => {
  const n = note(nasdaq(12.5), parseCompanyFacts(FACTS));
  assert.equal(n.status, "ok");
  assert.equal(n.check, "Checked against the company's own filing with the SEC, filed 2026-11-05: the revenue figure matches.");
  assert.match(n.revenue, /^Revenue of \$13 million in the quarter to 2026-09-30, up 25%/);
});

test("business note: when the two sources disagree, the SEC's figure is shown and the disagreement stated", () => {
  const n = note(nasdaq(31), parseCompanyFacts(FACTS));
  assert.equal(n.status, "doubt");
  assert.match(n.revenue, /^From the company's own filings with the SEC: revenue of \$13 million in the quarter to 2026-09-30, up 25% on a year earlier \(\$10 million\)\. Filed 2026-11-05\.$/);
  assert.ok(n.cautions.some((c) => /shows \$13 million for this quarter, not \$31 million/.test(c)));
});

test("business note: doubted or missing Nasdaq figures are replaced by the SEC's, with the reason", () => {
  const broken = nasdaq(12.5);
  broken.figures.quarters = [q("2025-09-30", 10), q("2025-12-31", 60), q("2026-03-31", 11), q("2026-09-30", 12.5)];
  const n = note(broken, parseCompanyFacts(FACTS));
  assert.equal(n.status, "ok");
  assert.match(n.revenue, /^From the company's own filings with the SEC/);
  assert.match(n.check ?? "", /^Nasdaq's page was not used: /);
  assert.match(note(null, parseCompanyFacts(FACTS)).revenue, /^From the company's own filings with the SEC/);
});

test("business note: SEC not connected says nothing; connected with no filing says so", () => {
  assert.equal(note(nasdaq(12.5)).check, null);
  assert.equal(note(nasdaq(12.5), null).check, "No quarterly filing with the SEC was found to check this against.");
});
