// node --experimental-strip-types --test src/lib/today-stall.test.ts
// clientwatch (2026-12-14): the owner saw Today stuck on "Reading…". Every read behind a Today section must end, either
// with its answer or with an honest message, and a failed read must never look like one still on its way. Read from
// the components' source (the repository's tests run without a browser); the deadline itself is tested in
// deadline.test.ts and the reporter in client-errors.test.ts.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const src = (f: string) => readFileSync(new URL(`../components/${f}`, import.meta.url), "utf8");

test("every Today section's own read has a deadline", () => {
  const sections: Array<[string, RegExp]> = [
    ["holds-up.tsx", /readWithin\(load\(\), "What holds up"\)/], // the "What holds up" strip, Today's first
    ["my-day.tsx", /readWithin\(fetchDay\(/], // My day
    ["top-picks.tsx", /readWithin\(read\(\), "The picks"\)/], // What to buy and bet on
    ["what-changed.tsx", /readWithin\(read\(\), "What changed"\)/], // What changed since the last session
    ["today-digest.tsx", /readWithin\(fetchBoard\(\)/], // Since the last close: the Explosive board
    ["today-digest.tsx", /readWithin\(fetchBets\(/], // Since the last close: both exchanges
    ["today-readings.tsx", /readWithin\(fetchSpikes\(\)/], // Where things stand: heavy-volume days
    ["today-readings.tsx", /readWithin\(fetchLines\(/], // Where things stand: trend lines
    ["ui/stored-copy.tsx", /withDeadline\(askRef\.current\(\)/], // Open buying windows (and every stored read)
    ["catalysts.tsx", /readWithin\(fetchIndex\(\)/], // shared catalyst index (Since the last close)
    ["after-hours.tsx", /readWithin\(fetchIt\(\)/], // shared after-hours read (Since the last close)
    ["squeeze-watch.tsx", /readWithin\(fetchView\(\)/], // shared squeeze read (Since the last close)
  ];
  const missing = sections.filter(([f, re]) => !re.test(src(f))).map(([f, re]) => `${f}: ${re}`);
  assert.deepEqual(missing, []);
});

test("the desk's start-up feeds cannot hold each other: the board and each queued feed have a deadline", () => {
  const desk = src("desk.tsx");
  assert.match(desk, /readWithin\(fetchBoard\(\), "The price board", BOARD_DEADLINE_MS\)/, "every feed waits behind the board");
  // tabs22: the task is started first so a held feed's lane can move on when its read answers (feed-hold.ts); the deadline is the same.
  assert.match(desk, /const task = tasks\[k\]\(\);[\s\S]{0,300}readWithin\(task, `The \$\{k\} feed`, FEED_DEADLINE_MS\)/, "three lanes: three stuck feeds held the rest");
});

test("a failed read never shows as 'Loading…'", () => {
  const readings = src("today-readings.tsx");
  assert.doesNotMatch(readings, /\.catch\(\(\) => setSpikes\(null\)\)/, "spikes failing set the same null as still reading");
  assert.match(readings, /spikesFailed \?\? "Loading…"/);
  const desk = src("desk.tsx");
  assert.doesNotMatch(desk, /\}\)\.catch\(\(\) => note\("Record failed"\)\)/, "the record failing left Track record on Loading… for good");
  assert.match(desk, /recordFailed \?\? "Loading…"/);
  assert.match(desk, /boardError \?\? "Loading prices…"/);
  assert.match(desk, /if \(k === "portfolio"\) setPortfolio\(\(cur\) => \(cur === undefined \? null : cur\)\)/);
  const digest = src("today-digest.tsx");
  assert.match(digest, /squeezeLoading \? "Loading…" : "Not readable just now/, "a failed squeeze read said Loading… for good");
  const squeeze = src("squeeze-watch.tsx");
  assert.match(squeeze, /viewMemo = null;\s*return null;/, "a failed shared read is forgotten so the next view asks again");
});

// tabs8 (2026-12-19): the open tab's own feeds waited for the price board, a chain that left Today's Start here and
// Since the close at 7-8 s (live check of ff6f7bd2). They now start with it; feeds for other tabs still follow it.
test("the open tab's feeds start before the price board is awaited, and are awaited after it", () => {
  const desk = src("desk.tsx");
  const start = desk.indexOf("const firstFeeds = Promise.all([...first].map(run));");
  const board = desk.indexOf('await readWithin(fetchBoard(), "The price board", BOARD_DEADLINE_MS)');
  const after = desk.indexOf("await firstFeeds;");
  assert.ok(start > 0 && board > start && after > board, `${start} < ${board} < ${after}`);
  assert.doesNotMatch(desk, /await Promise\.all\(\[\.\.\.first\]\.map\(run\)\)/, "the open tab's feeds no longer wait in line behind the board");
});

// tabs18 item 2: Today › Since starts its own reads at script load (lib/early-read.ts).
const { addressOpens, startEarly, takeEarly } = await import("./early-read.ts");

test("only an address that opens the named sub-tab of the tab starts a read", () => {
  assert.equal(addressOpens("?v=since", "today", ["since", "all"]), true);
  assert.equal(addressOpens("?tab=today&v=all", "today", ["since", "all"]), true);
  assert.equal(addressOpens("", "today", ["since"]), false, "Today's first sub-tab reads as before");
  assert.equal(addressOpens("?tab=markets&v=since", "today", ["since"]), false);
  assert.equal(addressOpens("?v=now", "today", ["since"]), false);
});

test("an early read is taken once, and not after its limit", async () => {
  let runs = 0;
  const t0 = 1_000_000;
  startEarly("k1", async () => ++runs, t0);
  startEarly("k1", async () => ++runs, t0);
  assert.equal(runs, 1, "a second start of a kept key does nothing");
  assert.equal(await takeEarly<number>("k1", 30_000, t0 + 1_000), 1);
  assert.equal(takeEarly("k1", 30_000, t0 + 2_000), null, "taken once");
  startEarly("k2", async () => 2, t0);
  assert.equal(takeEarly("k2", 30_000, t0 + 31_000), null, "too old: the panel asks afresh");
});

test("a failed early read is not an unhandled rejection before it is taken", async () => {
  startEarly("k3", () => Promise.reject(new Error("down")), 0);
  await new Promise((r) => setTimeout(r, 10));
  await assert.rejects(takeEarly("k3", 30_000, 1)!, /down/);
});

test("Since starts both of its own reads at script load and its panel takes them", () => {
  const src = readFileSync(new URL("../components/today-digest.tsx", import.meta.url), "utf8");
  assert.match(src, /addressOpens\(window\.location\.search, "today", \["since", "all"\]\)/);
  assert.match(src, /startEarly\("today:bets"/);
  assert.match(src, /startEarly\("today:board"/);
  assert.match(src, /takeEarly<[^>]+>\("today:board"\) \?\? askBoard\(\)/);
  assert.match(src, /takeEarly<.+>\("today:bets"\) \?\? askBets\(\)/);
});
