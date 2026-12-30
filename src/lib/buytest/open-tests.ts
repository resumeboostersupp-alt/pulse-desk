// buytest1: the table of open forward BUY tests (research/buytest/open-buy-tests.json) as it stands in round1.md.
// Rules only: the file holds what each register entry says it will do, never how an open test is going. Pure.
export type OpenTest = { id: string; market: string; firstPrice: string; held: string; cost: string; against: string; differs: string[]; leans: string; matters: string };
export type OpenTests = { about: string; asOf: string; tests: OpenTest[]; leftOut: Array<{ id: string; why: string }> };

/** What a test's first price is, and whether a reader of the page could have paid it. */
export const FIRST_PRICE: Readonly<Record<string, string>> = {
  "gone close": "the closing price the list was made from",
  "month-end close": "the month-end close the list was made from",
  "price before the news": "a price from before the reading existed",
  "later close": "a close after the reading was out",
  "open or minute price": "the next open, or a price minutes after it",
  "quote shown": "the asking price stored with the row",
  "resting order": "an order left at the best bid",
};
export const TOO_EARLY: readonly string[] = ["gone close", "month-end close", "price before the news"];
export const LEANS: readonly string[] = ["flatters", "unclear", "none"];
export const MATTERS: readonly string[] = ["big", "some", "small", "none"];

const kinds = (t: OpenTests) => Object.keys(FIRST_PRICE).map((k) => ({ k, of: t.tests.filter((x) => x.firstPrice === k) })).filter((x) => x.of.length);
const count = (xs: readonly OpenTest[], m: string) => xs.filter((x) => x.matters === m).length;

export function countsMarkdown(t: OpenTests): string {
  return ["| First price | What it is | Tests | Difference could decide it | Some | Small or none |", "|---|---|---:|---:|---:|---:|",
    ...kinds(t).map(({ k, of }) => `| ${k} | ${FIRST_PRICE[k]} | ${of.length} | ${count(of, "big")} | ${count(of, "some")} | ${count(of, "small") + count(of, "none")} |`),
    `| all | | ${t.tests.length} | ${count(t.tests, "big")} | ${count(t.tests, "some")} | ${count(t.tests, "small") + count(t.tests, "none")} |`].join("\n");
}
export function testsMarkdown(t: OpenTests): string {
  return ["| Test | Market | First price | Held | Cost charged | Against | Where it differs | Leans | Matters |", "|---|---|---|---|---|---|---|---|---|",
    ...t.tests.map((x) => `| ${x.id} | ${x.market} | ${x.firstPrice} | ${x.held} | ${x.cost} | ${x.against} | ${x.differs.join("; ") || "nowhere"} | ${x.leans} | ${x.matters} |`)].join("\n");
}
