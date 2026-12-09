// Evidence from the latest report: figures beyond revenue from a hand-made SEC company-facts file (the documented shape).
import { test } from "node:test";
import assert from "node:assert/strict";
import { NOT_IN_FIGURES, evidenceFromFacts, evidenceHint, filingLink } from "./revgrowth-evidence.ts";

const q = (start: string, end: string, val: number, form = "10-Q", filed = "2026-11-05", accn = "0001234567-26-000123") => ({ start, end, val, form, filed, accn, fy: 2026, fp: "Q3" });
const b = (end: string, val: number, filed = "2026-11-05", accn = "0001234567-26-000123") => ({ end, val, form: "10-Q", filed, accn });
const QUARTERS: Array<[string, string]> = [
  ["2025-07-01", "2025-09-30"], ["2025-10-01", "2025-12-31"], ["2026-01-01", "2026-03-31"], ["2026-04-01", "2026-06-30"], ["2026-07-01", "2026-09-30"],
];
function file(extra: Record<string, unknown> = {}) {
  const rev = [20e6, 22e6, 24e6, 26e6, 30e6]; // +50% on a year earlier
  return {
    cik: 1234567,
    entityName: "Made Up Corp",
    facts: {
      "us-gaap": {
        Revenues: { units: { USD: QUARTERS.map(([s, e], i) => q(s, e, rev[i], "10-Q", i === 4 ? "2026-11-05" : "2026-08-05")) } },
        GrossProfit: { units: { USD: [q("2025-07-01", "2025-09-30", 8e6), q("2026-07-01", "2026-09-30", 13.5e6)] } },
        ContractWithCustomerLiabilityCurrent: { units: { USD: [b("2025-09-30", 5e6, "2025-11-06", "0001234567-25-000099"), b("2026-09-30", 9e6)] } },
        RevenueRemainingPerformanceObligation: { units: { USD: [b("2025-09-30", 50e6), b("2026-09-30", 40e6)] } },
        AccountsReceivableNetCurrent: { units: { USD: [b("2025-09-30", 10e6), b("2026-09-30", 22e6)] } },
        InventoryNet: { units: { USD: [b("2025-09-30", 10e6), b("2026-09-30", 12e6)] } },
        PaymentsToAcquireBusinessesNetOfCashAcquired: { units: { USD: [q("2026-01-01", "2026-09-30", 15e6)] } },
        RevenueNotFromContractWithCustomer: { units: { USD: [q("2026-07-01", "2026-09-30", 9e6)] } },
        ...extra,
      },
    },
  };
}

test("each tagged figure becomes a dated fact tagged supports, warns or context", () => {
  const e = evidenceFromFacts(file())!;
  assert.equal(e.period, "2026-09-30");
  assert.equal(e.cik, "1234567");
  assert.ok(Math.abs((e.salesGrowth as number) - 0.5) < 1e-9);
  const by = Object.fromEntries(e.items.map((i) => [i.key, i]));
  // Deferred revenue +80% against sales +50%: supports.
  assert.equal(by.deferred.tone, "supports");
  assert.equal(by.deferred.text, "Money received for work not yet delivered was $9M, up 80% on a year earlier; sales were up 50%.");
  assert.equal(by.deferred.asOf, "2026-09-30");
  assert.equal(by.deferred.filed, "2026-11-05");
  // Contracted work down 20%: warns.
  assert.equal(by.rpo.tone, "warns");
  assert.match(by.rpo.text, /^Remaining performance obligations were \$40M, down 20% on a year earlier: about 1\.3 quarters of sales at the latest rate\.$/);
  // Receivables +120% against sales +50%: warns. Inventory +20% against sales +50%: context.
  assert.equal(by.receivables.tone, "warns");
  assert.equal(by.inventory.tone, "context");
  // Gross margin 40% -> 45%: supports.
  assert.equal(by.margin.tone, "supports");
  assert.match(by.margin.text, /^Gross margin was 45%, up 5 points on a year earlier\.$/);
  // Acquired growth is said to be acquired, and non-customer revenue to be possibly one-off.
  assert.match(by.acquired.text, /paid \$15M for acquisitions in the 9 months to 2026-09-30: part of the growth is bought, not organic/);
  assert.equal(by.acquired.tone, "warns");
  assert.match(by.oneOff.text, /^30% of the quarter's revenue \(\$9M\) was not from selling to customers/);
  assert.equal(evidenceHint(e), "7 items: 2 support, 4 warn");
});

test("guidance is never claimed from figures: the fold says it was not read", () => {
  const e = evidenceFromFacts(file())!;
  assert.deepEqual(e.notRead, NOT_IN_FIGURES);
  assert.ok(e.notRead.some((t) => /^Guidance: not read\./.test(t)));
  assert.ok(!e.items.some((i) => /guidance/i.test(i.text)));
});

test("a file with revenue only gives no items; no revenue gives nothing; junk never throws", () => {
  const bare = { cik: "0000000042", facts: { "us-gaap": { Revenues: file().facts["us-gaap"].Revenues } } };
  const e = evidenceFromFacts(bare)!;
  assert.deepEqual(e.items, []);
  assert.equal(evidenceHint(e), "nothing beyond revenue is tagged");
  assert.equal(evidenceFromFacts({ facts: { "us-gaap": {} } }), null);
  assert.equal(evidenceFromFacts(null), null);
  assert.equal(evidenceFromFacts("x"), null);
  assert.equal(evidenceHint(null), "not read yet");
});

test("a filing link is built only from a real company number, and falls back to the company's filing list", () => {
  assert.equal(filingLink("1234567", "0001234567-26-000123"), "https://www.sec.gov/Archives/edgar/data/1234567/000123456726000123/0001234567-26-000123-index.htm");
  assert.match(filingLink("1234567", null) as string, /action=getcompany&CIK=1234567/);
  assert.equal(filingLink(null, "0001234567-26-000123"), null);
  assert.equal(filingLink("12 34", null), null);
});
