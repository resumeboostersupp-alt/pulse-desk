// bets12 item 3 (the ratings4 rule's equivalent for bets): the ONE line a bet pick carries, saying in this order
//   1. its tested status: test (a) of the price bands, 2026-12-08-favourite-longshot-bands-forward (buying the side
//      priced in a band at the ask, after the taker fee), by its own state and judging date;
//   2. its after-fee result so far: the record cell of the pick's exchange, subject and price band (bet-value.ts
//      recordFor: its own subject when that cell has enough sides, else every subject on the exchange), with n.
// Every figure comes from the caller's stored value record (bet-value.server.ts valueRecord, kept in kv); none is typed
// here. Firm wording ("Tested: passed") only when the test has judged the pick's own cell PASSED. Pure: the pages, the
// boards and the tests run it. Used by the picks board (outside-ledger.server.ts picksBoard) for "the likeliest
// winners"; the event cards already print the same two parts (bet-value.tsx sections 2 and 3) and the verdicts their
// record line (bet-verdict.ts recordLine).
import { bandOf, bandText, fmtCents, recordFor, TEST_A, type ACell, type RecordCell, type TestState } from "./bet-value.ts";
import type { Subject } from "./bets-board.ts";

export type PickRecordIn = { cells: RecordCell[]; a: { state: TestState; judgeOn: string; passed: ACell[] } } | null | undefined;

const VENUE: Record<string, string> = { kalshi: "Kalshi", polymarket: "Polymarket" };

/** The status half: never firmer than the test's own state for this cell. */
export function pickTestedWords(rec: PickRecordIn, venue: string, subject: Subject, sidePrice: number): string {
  const judge = rec?.a.judgeOn ?? TEST_A.judgeOn;
  const state = rec?.a.state ?? "collecting";
  const band = bandOf(sidePrice);
  const passedHere = state === "passed" && !!rec?.a.passed.some((c) => c.venue === venue && c.subject === subject && c.band === band);
  if (passedHere) return `Tested: passed in its price band (${TEST_A.id})`;
  if (state === "did not pass" || state === "passed") return `Tested: did not pass in its price band (${TEST_A.id})`;
  if (state === "too few to tell") return `Tested: too few to tell (${TEST_A.id})`;
  return `Untested as an edge: its price-band test is collecting, judged ${judge}`;
}

/** The result half: the record cell after the fee, or why there is none. */
export function pickRecordWords(rec: PickRecordIn, venue: string, subject: Subject, sidePrice: number): string {
  const band = bandOf(sidePrice);
  if (band < 0) return "no price band for this price";
  const found = rec ? recordFor(rec.cells, venue, subject, sidePrice) : null;
  if (!found) return `no settled side priced ${bandText(band)} on ${VENUE[venue] ?? venue} in our record yet`;
  const c = found.cell;
  const where = `${VENUE[venue] ?? venue}${c.subject === "All" ? "" : ` ${c.subject}`}`;
  if (c.verdict === "too few") return `only ${c.n.toLocaleString("en-US")} settled sides priced ${bandText(c.band)} on ${where} so far, too few to read`;
  return `sides priced ${bandText(c.band)} on ${where} made ${fmtCents(c.result)} a share after the fee on ${c.n.toLocaleString("en-US")} settled`;
}

/** The whole line: "<status>. Our record: <result>." */
export function pickEvidenceLine(rec: PickRecordIn, venue: string, subject: Subject, sidePrice: number): string {
  return `${pickTestedWords(rec, venue, subject, sidePrice)}. Our record: ${pickRecordWords(rec, venue, subject, sidePrice)}.`;
}
