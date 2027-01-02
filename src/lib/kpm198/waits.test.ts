// kpm198 (register 2027-01-02-kpm198-ask-old-bets-less-often): the waits as plain arithmetic, and two made-up weeks of half hours with
// the older waits and the new ones side by side. Nothing here is a real bet.
//   node --experimental-strip-types --test src/lib/kpm198/waits.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { addCalls, queueCounts, statesOf, type Tally, type Waiting } from "./tally.ts";
import { isDue, todayHours, waitHours, WAITS, type Said } from "./waits.ts";

test("the waits: as today for three days, then three hours, six after a week; paid out in part once a week", () => {
  assert.deepEqual([1, 47, 71.9, 72, 167, 168, 2000].map((a) => waitHours("pending", a)), [1, 1, 1, 3, 3, 6, 6]);
  assert.deepEqual([1, 100, 2000].map((a) => waitHours("missing", a)), [1, 3, 6]);
  for (const age of [1, 30, 500]) for (const said of ["open", "failed"] as const) assert.equal(waitHours(said, age), todayHours(said, age));
  assert.equal(waitHours("part", 5), 168);
  const longest = Math.max(...[1, 100, 2000].flatMap((a) => (["pending", "missing", "open", "failed"] as const).map((s) => waitHours(s, a))));
  assert.equal(longest, 6, "never longer than the longest wait the queue already had");
});

test("the last three hours of the day and the 30th day keep the older wait; a bet paid out in part is asked when it passes 120 days", () => {
  assert.deepEqual([20, 21, 23, 0].map((hour) => isDue("pending", 400, 1.1, hour)), [false, true, true, false]);
  assert.deepEqual([28, 29, 30, 31, 32].map((d) => isDue("pending", d * 24, 1.1, 9)), [false, true, true, true, false]);
  assert.equal(isDue("pending", 400, 0.9, 22), false, "never sooner than an hour");
  assert.equal(isDue("open", 400, 5, 22), false, "still trading: six hours, as today");
  assert.equal(isDue("part", 400, 100, 22), false);
  assert.deepEqual([[2881, 20], [2881, 0.5], [2900, 21]].map(([age, ago]) => isDue("part", age, ago, 9)), [true, false, true]);
});

// A made-up exchange: bets close evenly through the day; most are settled by the first question, some within two weeks, some never.
type Bet = { close: number; ends: number; said: Said | null; asked: number; stored: number | null; part: boolean };
const HALF = 0.5, START = 24 * 30, END = START + 24 * 14;
type World = { /** share that never gets a yes or no, and how many of those were paid out in part */ never: number; part: number };
function bets(w: World): Bet[] {
  const out: Bet[] = [], draw = (i: number, n: number) => ((Math.sin(i * 12.9898 + n * 78.233) * 43758.5453) % 1 + 1) % 1;
  for (let i = 0; i < 264 * END; i++) {
    const close = i / 264, r = draw(i, 1), never = r < w.never;
    // Bets of the month before the two weeks matter only if they are still waiting: the quick ones are left out.
    const lag = never ? Infinity : r < w.never + 0.016 ? 24 * 14 * draw(i, 2) ** 2 : r < 0.1 ? 24 * draw(i, 2) : 1;
    if (close + lag < START - 12) continue;
    out.push({ close, ends: close + lag, said: null, asked: -1, stored: null, part: never && draw(i, 3) < w.part });
  }
  return out;
}
function run(slow: boolean, w: World) {
  const all = bets(w), requests: number[] = [], most: number[] = [];
  let open: Bet[] = [], next = 0, asks = 0;
  const places = { day: [] as boolean[], evening: [] as boolean[] };
  for (let t = START; t < END; t += HALF) {
    while (next < all.length && all[next].close + 2 <= t) open.push(all[next++]);
    const hour = t % 24;
    let sent = 0, room = false;
    for (let call = 0; call < 3; call++) {
      const now = t + call / 60;
      const due = open.filter((b) => b.said == null || (slow ? isDue(b.said, now - b.close, now - b.asked, hour) : now - b.asked >= todayHours(b.said === "part" ? "pending" : b.said, now - b.close)));
      if (!due.length) break;
      const mine = due.sort((a, b) => (a.said == null ? 0 : 1) - (b.said == null ? 0 : 1) || a.asked - b.asked || b.close - a.close).slice(0, 300), spare = (per: number) => (per - (mine.length % per)) % per;
      sent += Math.ceil(mine.length / 100); asks += mine.length;
      // The second looks at stored results stand before the prices of coming games.
      room ||= spare(100) - Math.min(spare(60), spare(100)) >= 20;
      for (const b of mine) { b.asked = now; b.said = b.part && slow ? "part" : "pending"; if (b.ends <= now) b.stored = now; }
      open = open.filter((b) => b.stored == null);
    }
    requests.push(sent); most.push(open.length); places[hour >= WAITS.evening ? "evening" : "day"].push(room);
  }
  const share = (x: boolean[]) => x.filter(Boolean).length / x.length;
  return { all, requests, asks, waiting: most.at(-1)!, room: share(places.day), evening: share(places.evening) };
}

const sum = (x: number[]) => x.reduce((a, b) => a + b, 0);
for (const [name, w, most, phase] of [
  ["about 2,300 wait, most of them paid out in part", { never: 0.006, part: 0.9 }, 0.5, 1.5],
  ["about 2,300 wait and none was paid out in part", { never: 0.006, part: 0 }, 0.7, 1.5],
  ["about 3,500 wait and none was paid out in part", { never: 0.0102, part: 0 }, 0.75, 2.6],
  ["few wait", { never: 0.001, part: 0.5 }, 0.9, 1.5],
] as Array<[string, World, number, number]>) test(`two made-up weeks, ${name}: fewer questions and requests, and no ending late for a last day`, () => {
  const was = run(false, w), is = run(true, w);
  let latest = 0, young = 0, sumYoung = 0;
  const lost: number[] = [];
  was.all.forEach((b, i) => {
    const n = is.all[i];
    if (b.stored == null) return;
    const later = (n.stored ?? END) - b.stored;
    latest = Math.max(latest, later);
    if (b.stored - b.close < 72) { young = Math.max(young, later); sumYoung += later; }
    // Stored before a midnight the old way and only after it the new way, although given more than two hours before it.
    for (let day = START + 24; day <= END; day += 24) if (b.stored < day && (n.stored ?? END) >= day && b.ends < day - 2) lost.push(day);
  });
  if (process.env.SHOW) console.log(name, { asks: [was.asks, is.asks], requests: [sum(was.requests), sum(is.requests)], waiting: [was.waiting, is.waiting], room: [was.room, is.room], evening: [was.evening, is.evening], latest, young, mean: sumYoung / was.all.length, lost: lost.length });
  assert.ok(is.asks <= was.asks * most, `${is.asks} of ${was.asks} questions`);
  assert.ok(sum(is.requests) < sum(was.requests), `${sum(is.requests)} of ${sum(was.requests)} requests`);
  assert.ok(Math.max(...is.requests) <= 9);
  assert.ok(latest <= WAITS.old + 1, `${latest}`);
  // A bet of under three days has the same wait both ways, only not in the same minute; with a long queue the evening's first hours
  // are as slow as every hour is today. On average its ending is not stored later.
  assert.ok(young <= phase && sumYoung <= 0.01 * was.all.length, `${young}, ${sumYoung / was.all.length} on average`);
  assert.deepEqual(lost, []);
});

test("the counts: what was asked a day, Kalshi's word for the unsettled, and the queue with only the set-aside names", () => {
  let t: Tally | null = null;
  const day = Date.UTC(2030, 0, 1, 5);
  for (let i = 0; i < 20; i++) t = addCalls(t, day + i * 86_400_000, { kalshi: { asked: 300, again: 250, requests: 3, roomy: i % 2 === 0 } }, { closed: 4 });
  t = addCalls(t, day + 19 * 86_400_000, { kalshi: { asked: 20, again: 0, requests: 1, roomy: true }, polymarket: { asked: 40, again: 1, requests: 1, roomy: false } }, { determined: 2 });
  assert.equal(Object.keys(t.days).length, 14);
  assert.deepEqual(t.days["2030-01-20"], { kalshi: { calls: 2, asked: 320, again: 250, requests: 4, roomy: 1 }, polymarket: { calls: 1, asked: 40, again: 1, requests: 1, roomy: 0 } });
  assert.deepEqual(t.states, { determined: 2 });
  assert.deepEqual(statesOf([{ status: "Closed" }, { status: "closed" }, { status: "<b>" }, {}]), { closed: 2, "no word": 2 });
  const row = (id: string, o: Partial<Waiting>): Waiting => ({ venue: "kalshi", id, kind: "Sports", said: "pending", asks: 5, days: 2.5, ago: 1, gone: false, due: false, ...o });
  const q = queueCounts([row("A", {}), row("B", { asks: 9, days: 40, due: true }), row("C", { said: "part" }), row("D", { said: "missing", gone: true, days: 8 }), row("E", { said: null, asks: 0, days: 0.1, kind: "" }), row("F", { said: "answered" })]).kalshi;
  assert.deepEqual([q.waiting, q.dueNow, q.setAside], [6, 1, { paidInPart: ["C"], notReturned: ["D"] }]);
  assert.deepEqual(q.bySaid["closed, not settled"], { bets: 2, byAge: { "under 3 days": 1, "over 30 days": 1 }, timesAskedMiddle: 9, timesAskedMost: 9 });
  assert.deepEqual(q.byKind["no kind"], { "never asked": 1 });
  assert.deepEqual([q.byDaysSinceClose["2"], q.byDaysSinceClose["40"]], [3, 1]);
  assert.ok(!JSON.stringify({ ...q, setAside: null }).includes("\"A\""), "only the names set aside are given");
});
