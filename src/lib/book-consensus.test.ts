import test from "node:test";
import assert from "node:assert/strict";
import { bookLine } from "./book-consensus.ts";

const now = Date.parse("2026-12-03T12:00:00Z");
const book = (key: string, h: number, a: number) => ({ key, title: key, lastUpdate: "2026-12-03T11:00:00Z", prices: { "Los Angeles Rams": h, "Kansas City Chiefs": a } });
const event = { id: "1", sport: "americanfootball_nfl", commence: "2026-12-04T01:15:00Z", home: "Los Angeles Rams", away: "Kansas City Chiefs", books: [book("a", 1.8, 2.1), book("b", 1.83, 2.05), book("c", 1.77, 2.15)] };

test("the consensus is matched by both teams and the kickoff, and needs three books", () => {
  const line = bookLine([event], "Los Angeles Rams", "Kansas City Chiefs", "2026-12-04T01:15Z", now);
  assert.ok(line && line.books === 3 && line.home > 0.5 && line.home < 0.56 && line.low <= line.home && line.high >= line.home);
  assert.equal(bookLine([event], "Kansas City Chiefs", "Los Angeles Rams", "2026-12-04T01:15Z", now), null, "home and away swapped is a different game");
  assert.equal(bookLine([event], "Los Angeles Rams", "Kansas City Chiefs", "2026-12-11T01:15Z", now), null, "another week");
  assert.equal(bookLine([{ ...event, books: event.books.slice(0, 2) }], "Los Angeles Rams", "Kansas City Chiefs", "2026-12-04T01:15Z", now), null);
});
