// cause9: the state of a stock at the close before its news (state.ts), the lines, the words of the page and its server side.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { sessionNumber } from "../rise/bars.ts";
import { movedOn, resultsSessions } from "./last-results.server.ts";
import * as W from "./state-words.ts";
import * as S from "./state.ts";

const T = 700, A = 600, row = (f: (t: number) => number) => Float64Array.from({ length: T }, (_, t) => f(t));
const market = (o: Partial<S.Known> = {}): S.Known => ({ c: row(() => 10), price: row(() => 10), spy: row(() => 100), have: Float64Array.from({ length: T + 1 }, (_, t) => t), since: 0, papers: [], results: [], shares: [], shorts: [], ...o });
const at = (o: Partial<S.Known>, a = A, lo = 0) => S.stateAt(market(o), a, lo);

test("nothing after the close of the day changes a state: prices, papers, share counts and short reports", () => {
  const c = row((t) => 10 + Math.sin(t / 9)), before = { c, price: c, results: [400, 460, 520, 580], papers: [400, 460, 520, 580], shares: [[430, 420, 3e7], [560, 550, 3.3e7]] as const, shorts: [[585, 4e6]] as const };
  const after = { ...before, c: row((t) => (t > A ? 99 : c[t])), price: row((t) => (t > A ? 99 : c[t])), spy: row((t) => (t > A ? 1 : 100)), results: [...before.results, A + 1], papers: [...before.papers, A + 1], shares: [...before.shares, [A + 1, 590, 9e9]] as never, shorts: [...before.shorts, [A - S.STATE.shortLag + 1, 3e7]] as never };
  const was = at(before); assert.deepEqual(at(after), was); assert.ok(Object.values(was).every((v) => v !== -1), "every state was known");
});
test("each state at its line", () => {
  const n = (x: number) => ({ shares: [[590, 580, x]] as const });
  assert.deepEqual([at(n(4.9e7)).small, at(n(5e7)).small, at({}).small, at({ shares: [[A - 131, 400, 1e6]] }).small], [1, 0, -1, -1]);
  assert.deepEqual([at({ c: row((t) => (t > A - 5 ? 11.01 : 10)) }).upweek, at({ c: row((t) => (t > A - 5 ? 10.9 : 10)) }).upweek], [1, 0]);
  const c = row((t) => (t === 500 ? 12 : t === 450 ? 8 : 10)); assert.deepEqual([at({ c }).high, at({ c }).low, at({ c: row((t) => (t === 500 ? 10.5 : 10)) }).high, at({ c: row((t) => (t === 450 ? 9.2 : 10)) }).low], [0, 0, 1, 1]);
  assert.deepEqual([at({ papers: [A - 41] }).quiet, at({ papers: [A - 42] }).quiet, at({ since: A - 40 }).quiet], [0, 1, -1]);
  const jump = row((t) => (t >= 560 ? 13 : 10)); assert.deepEqual([at({ c: jump, results: [500, 560] }).jumpy, at({ results: [500, 560] }).jumpy, at({ c: jump, results: [560] }).jumpy], [1, 0, -1]);
  assert.deepEqual([at({ ...n(1e7), shorts: [[A - 8, 1e6]] }).shorted, at({ ...n(1e7), shorts: [[A - 8, 9e5]] }).shorted, at({ ...n(1e7), shorts: [[A - 7, 1e6]] }).shorted, at({ ...n(1e7), shorts: [[A - 24, 1e6]] }).shorted], [1, 0, -1, -1]);
  assert.deepEqual([at({ spy: row((t) => (t > 560 ? 94 : 100)) }).mood, at({}).mood], [1, 0]);
});
test("a day of 2025 never reads the closed years", () => {
  const lo = A - 10, s = at({ shares: [[590, 580, 1e7]], results: [500, 560], shorts: [[580, 1e6]] }, A, lo);
  assert.deepEqual([s.small, s.high, s.low, s.quiet, s.jumpy, s.shorted, s.mood], [-1, -1, -1, -1, -1, -1, -1]);
});
test("the words of a state: a tilt needs every line, and few events are no answer", () => {
  const c = (o: Partial<S.Cell>): S.Cell => ({ likeRises: 200, likeFalls: 200, rises: 0, falls: 0, lift: 1, fallLift: 1, tilt: 1, p: 1, fallP: 1, tiltP: 1, parts: [{ lift: 1, fallLift: 1, tilt: 1 }, { lift: 1, fallLift: 1, tilt: 1 }], own: { tilt: 1, from: 0.5, to: 2 }, ...o }) as S.Cell;
  assert.equal(S.wordOf(c({}), 1, 1, 1), "adds nothing we can measure"); assert.equal(S.wordOf(c({ likeFalls: 60 }), 1, 1, 1), "too few to tell");
  const up = { lift: 1.6, tilt: 1.6, parts: [{ lift: 1.6, fallLift: 1, tilt: 1.6 }, { lift: 1.6, fallLift: 1, tilt: 1.6 }], own: { tilt: 1.5, from: 1.1, to: 2 } } as Partial<S.Cell>;
  assert.equal(S.wordOf(c(up), 0.01, 1, 0.01), "tilts to rises"); assert.equal(S.wordOf(c({ ...up, own: { tilt: 1.5, from: 0.9, to: 2 } as S.Cell["own"] }), 0.01, 1, 0.01), "more rises"); assert.equal(S.wordOf(c(up), 0.2, 1, 0.2), "adds nothing we can measure");
});
test("the page's figures are the study's own, and its words are plain", () => {
  const g = JSON.parse(readFileSync(new URL("../../../research/cause/round9.json", import.meta.url), "utf8")).groups.results, { all, jumpy, line } = W.NEWS_DAYS, z = g.states.jumpy;
  assert.deepEqual([all.days, all.rises, all.falls], [g.all.events, g.all.rises, g.all.falls]); assert.equal(line, S.STATE.jumpy);
  assert.deepEqual({ ...jumpy }, { days: z.there, rises: z.per1000.rises, risesRange: z.per1000.risesRange, falls: z.per1000.falls, fallsRange: z.per1000.fallsRange, likeRises: z.per1000.likeRises, likeFalls: z.per1000.likeFalls }); assert.equal(z.word, "more of both");
  assert.match(W.resultsWords("ABC", { days: 4, average: 0.123 })!, /^On its last four results days ABC moved 12\.3% on average.*128 brought a rise.*125 a fall.*all stocks it was 42 and 42; for stocks like them in swing, price, past gain and trading, 66 and 61\.$/);
  assert.match(W.resultsWords("ABC", { days: 2, average: 0.031 })!, /last two results days ABC moved 3\.1%.*under the 10%.*42 brought a rise.*42 a fall.*128 and 125; for stocks like them in swing, price, past gain and trading, 66 and 61\.$/);
  assert.equal(W.resultsWords("ABC", null), null); assert.equal(W.resultsWords("ABC", { days: 1, average: 0.2 }), null);
  for (const t of [W.resultsSmall, W.resultsWords("ABC", { days: 3, average: 0.2 })!]) assert.doesNotMatch(t, /NaN|undefined|Infinity|\bbuy\b|\bsell\b|chance of/i);
});
/** Trading days of 2026. */
const days: string[] = []; for (let t = Date.UTC(2026, 0, 2); days.length < 200; t += 86_400_000) { const d = new Date(t).toISOString().slice(0, 10), y = new Date(t - 86_400_000).toISOString().slice(0, 10); if (sessionNumber(d) > sessionNumber(y)) days.push(d); }
test("the server side: the last results days as the study read them", () => {
  const flat = { d: days, c: days.map(() => 100), doubts: [] }, x = { d: days, c: days.map((_, t) => (t >= 150 ? 130 : t >= 90 ? 110 : 100)), doubts: [] };
  const r = movedOn([days[90], days[150]], x, flat)!; assert.equal(r.days, 2); assert.ok(Math.abs(r.average - (0.1 + (130 / 110 - 1)) / 2) < 1e-12);
  assert.equal(movedOn([days[150]], x, flat), null, "one day says nothing"); assert.equal(movedOn([days[90], days[150], "2027-06-01"], x, flat)?.days, 2, "a paper after the last close is not used");
  assert.equal(movedOn([20, 50, 90, 120, 150].map((t) => days[t]), x, flat)?.days, 4);
  assert.equal(movedOn([days[90], days[150]], { ...x, doubts: [{ day: days[150], kind: "split" }] as never }, flat), null, "a price in doubt");
});
test("the store's results papers count from the session they first reached; other papers do not", async () => {
  const { migratedDb } = await import("../test-pglite.ts"), sql = await migratedDb(), put = (n: number, form: string, items: string, when: string) => sql.query("insert into sec_filings (cik, accession, form, items, filed, accepted_at, accepted_raw) values ('77', $1, $2, $3, $4::date, $5::timestamptz, $6)", [`0000000077-26-00000${n}`, form, items, when.slice(0, 10), when, when]);
  await sql`insert into securities (security_id, kind, name, exchange, cik, active, first_seen, last_seen) values ('US-77', 's', 'A Company', 'Q', '77', true, '2026-01-01', '2026-12-30')`;
  await sql`insert into security_ids (security_id, scheme, value, valid_from) values ('US-77', 'yahoo', 'ZZ-A', '2019-01-01')`;
  await put(1, "8-K", "2.02,9.01", "2026-03-10T14:05:00.000Z"); await put(2, "8-K", "2.02", "2026-06-09T21:05:00.000Z"); await put(3, "8-K", "8.01", "2026-07-01T14:05:00.000Z"); await put(4, "10-Q", "", "2026-07-02T14:05:00.000Z");
  const got = await resultsSessions(sql, "ZZ.A", "2026-12-01"); assert.equal(got.length, 2); assert.ok(got[0] <= "2026-03-10" && got[1] >= "2026-06-09", String(got));
});
test("what a visitor sees: the paragraph with its small print, and nothing when too little is known", async () => {
  const { tsxImports, wordsOf } = await import("../test-tsx.ts"); tsxImports();
  const [{ ResultsDays }, { createElement }, { renderToStaticMarkup }] = await Promise.all([import("../../components/results-days.tsx"), import("react"), import("react-dom/server")]);
  const draw = (last: W.LastResults | null) => wordsOf(renderToStaticMarkup(createElement(ResultsDays, { symbol: "ABC", last })));
  assert.equal(draw({ days: 4, average: 0.123 }), `When results came out ${W.resultsWords("ABC", { days: 4, average: 0.123 })} ${W.resultsSmall}`); assert.equal(draw(null), "");
});
