// owneryes (2026-12-14): the Senate's Periodic Transaction Reports from eFD, the pure parts. SYNTHETIC pages shaped like
// eFD's (made-up senators and rows); nothing is asked of any host here.
//   node --experimental-strip-types --test src/lib/senate-trades.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { EFD_HOST, csrfFromHtml, isChallenge, parsePtrPage, parseReportList, ptrPageUrl, senateDate } from "./senate-trades.ts";

const LANDING = `<html><body><form method="post"><input type="hidden" name="csrfmiddlewaretoken" value="tok123ABC"><input type="checkbox" name="prohibition_agreement" value="1"></form></body></html>`;

test("the agreement form's token is read; a challenge page is recognised", () => {
  assert.equal(csrfFromHtml(LANDING), "tok123ABC");
  assert.equal(csrfFromHtml("<html>nothing</html>"), null);
  assert.ok(isChallenge("<html><title>Access Denied</title></html>"));
  assert.ok(isChallenge("<div class='g-recaptcha'></div>"));
  assert.ok(isChallenge("Please verify you are a human"));
  assert.ok(!isChallenge(LANDING));
});

test("the report list: e-filed PTRs and paper filings, filer and date", () => {
  const json = {
    draw: 1, recordsTotal: 3, recordsFiltered: 3, result: "ok",
    data: [
      ["Jane Q", "Example", "Example, Jane Q (Senator)", '<a href="/search/view/ptr/0a1b2c3d-1111-2222-3333-444455556666/" target="_blank">Periodic Transaction Report for 11/20/2026</a>', "11/22/2026"],
      ["John", "Sample", "Sample, John (Senator)", '<a href="/search/view/paper/9f8e7d6c-1111-2222-3333-444455556666/" target="_blank">Periodic Transaction Report (paper)</a>', "10/02/2026"],
      ["Bad", "Row", "x", "no link", "13/45/2026"],
    ],
  };
  const r = parseReportList(json);
  assert.equal(r.total, 3);
  assert.deepEqual(r.rows.map((x) => [x.id, x.kind, x.first, x.last, x.filed]), [
    ["0a1b2c3d-1111-2222-3333-444455556666", "ptr", "Jane Q", "Example", "2026-11-22"],
    ["9f8e7d6c-1111-2222-3333-444455556666", "paper", "John", "Sample", "2026-10-02"],
  ]);
  assert.equal(parseReportList({ nope: 1 }).rows.length, 0);
  assert.equal(ptrPageUrl("ptr", "0a1b2c3d-1111-2222-3333-444455556666"), `https://${EFD_HOST}/search/view/ptr/0a1b2c3d-1111-2222-3333-444455556666/`);
  assert.equal(senateDate("1/5/2026"), "2026-01-05");
});

const PTR = `<html><body><h2>Periodic Transaction Report for 11/20/2026</h2>
<table class="table table-striped"><thead><tr><th>#</th><th>Transaction Date</th><th>Owner</th><th>Ticker</th><th>Asset Name</th><th>Asset Type</th><th>Type</th><th>Amount</th><th>Comment</th></tr></thead>
<tbody>
<tr><td>1</td><td>11/03/2026</td><td>Spouse</td><td><a href="https://finance.yahoo.com/q?s=ZZQX" target="_blank">ZZQX</a></td><td>Zzq Example Corp - Common Stock</td><td>Stock</td><td>Purchase</td><td>$1,001 - $15,000</td><td>--</td></tr>
<tr><td>2</td><td>11/04/2026</td><td>Self</td><td>--</td><td>US Treasury Note 4.25% &amp; more</td><td>Other Securities</td><td>Sale (Partial)</td><td>$15,001 - $50,000</td><td>Rebalance</td></tr>
<tr><td>3</td><td>11/05/2026</td><td>Joint</td><td>QQZ</td><td>Qqz Holdings Inc</td><td>Stock Option</td><td>Sale (Full)</td><td>Over $50,000,000</td><td>--</td></tr>
<tr><td>4</td><td>11/06/2026</td><td>Child</td><td>ZZQX</td><td>Zzq Example Corp</td><td>Stock</td><td>Exchange</td><td>$50,001 - $100,000</td><td></td></tr>
</tbody></table></body></html>`;

test("a PTR page's table: every row, owner, ticker, type and amount bounds", () => {
  const rows = parsePtrPage(PTR);
  assert.equal(rows.length, 4);
  assert.deepEqual(rows[0], { n: 1, txDate: "2026-11-03", owner: "spouse", ticker: "ZZQX", asset: "Zzq Example Corp - Common Stock", assetType: "stock", tx: "buy", amount: "$1,001 - $15,000", amountLo: 1001, amountHi: 15000, comment: null });
  assert.equal(rows[1].ticker, null);
  assert.equal(rows[1].asset, "US Treasury Note 4.25% & more");
  assert.equal(rows[1].tx, "partial sale");
  assert.equal(rows[1].assetType, "other");
  assert.equal(rows[1].comment, "Rebalance");
  assert.equal(rows[2].tx, "sell");
  assert.equal(rows[2].assetType, "option");
  assert.equal(rows[2].amountLo, 50_000_001, "as the House parser reads \"Over\"");
  assert.equal(rows[2].amountHi, null);
  assert.equal(rows[3].owner, "dependent");
  assert.equal(rows[3].tx, "exchange");
  assert.deepEqual(parsePtrPage("<html>no table</html>"), []);
});
