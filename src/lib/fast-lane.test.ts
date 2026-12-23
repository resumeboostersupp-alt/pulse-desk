// The fast lane's rules (assets2-a): off unless switched on; fixed sorted groups so the edge cache is shared; strict
// symbol checks; hourly ceilings per host; the board's kv copy only inside the database window.
import "../../scripts/no-real-fetch.mjs"; // audit16: no request leaves the machine (scripts/fetch-guard.test.mjs)
import assert from "node:assert/strict";
import { test } from "node:test";
import { FAST_LANE, HourBudget, LaneClient, LaneOff, boardKvWriteDue, fastLaneOn, groupsOf, parseSymbols, sharedCache } from "./fast-lane.ts";

test("off unless REALTIME_FAST_LANE is exactly on", () => {
  assert.equal(fastLaneOn({}), false);
  assert.equal(fastLaneOn(undefined), false);
  assert.equal(fastLaneOn({ REALTIME_FAST_LANE: "1" }), false);
  assert.equal(fastLaneOn({ REALTIME_FAST_LANE: "On " }), true);
});

test("symbols are upper-cased, deduped and sorted; a bad one or too many is refused", () => {
  assert.deepEqual(parseSymbols("msft,AAPL,aapl,^GSPC,ES=F"), ["AAPL", "ES=F", "MSFT", "^GSPC"]);
  assert.equal(parseSymbols(null), null);
  assert.equal(parseSymbols(""), null);
  assert.equal(parseSymbols("AAPL,<script>"), null);
  assert.equal(parseSymbols(Array.from({ length: FAST_LANE.group + 1 }, (_, i) => `S${i}`).join(",")), null);
  assert.equal(parseSymbols(Array.from({ length: FAST_LANE.group }, (_, i) => `S${i}`).join(","))?.length, FAST_LANE.group);
});

test("the browser's groups follow the page's order, each sorted, so the same list makes the same addresses", () => {
  const a = Array.from({ length: 45 }, (_, i) => `T${String(44 - i).padStart(2, "0")}`);
  assert.deepEqual(groupsOf(a), groupsOf([...a]));
  assert.deepEqual(groupsOf(a).map((g) => g.length), [20, 20, 5]);
  assert.equal(groupsOf(a)[0].at(-1), "T44", "the first symbols asked for are in the first group");
  assert.deepEqual(groupsOf(a)[0], [...groupsOf(a)[0]].sort());
  assert.deepEqual(groupsOf(["x", "bad sym", "X"]), [["X"]]);
});

test("shared answers: the edge keeps them s-maxage, the browser only a few seconds", () => {
  const h = sharedCache(15, 30);
  assert.equal(h["cdn-cache-control"], "public, s-maxage=15, stale-while-revalidate=30");
  assert.equal(h["cache-control"], "public, max-age=5, stale-while-revalidate=30");
});

test("hourly ceilings per host: spent, held back, reset at the next hour", () => {
  const b = new HourBudget({ y: 50 });
  const t = Date.parse("2026-12-14T15:10:00Z");
  assert.equal(b.allows("y", 50, t), true);
  b.spend("y", 45, t);
  assert.equal(b.allows("y", 5, t), true);
  assert.equal(b.allows("y", 6, t), false);
  b.holdBack("y", t);
  assert.deepEqual(b.snapshot(t), [{ host: "y", used: 45, ceiling: 50, heldBack: 1 }]);
  assert.equal(b.allows("other", 10_000, t), true, "a host with no ceiling is not limited");
  assert.equal(b.allows("y", 50, t + 3_600_000), true, "a new hour starts at zero");
  assert.deepEqual(b.snapshot(t + 3_600_000).find((r) => r.host === "y"), { host: "y", used: 0, ceiling: 50, heldBack: 0 });
});

test("the board's kv copy is written only inside the database window, at most every ten minutes", () => {
  const inside = Date.parse("2026-12-14T15:33:00Z");
  const outside = Date.parse("2026-12-14T15:41:00Z");
  assert.equal(boardKvWriteDue(inside, null), true);
  assert.equal(boardKvWriteDue(outside, null), false);
  assert.equal(boardKvWriteDue(inside, inside - 5 * 60_000), false);
  assert.equal(boardKvWriteDue(inside, inside - 10 * 60_000), true);
});

test("a list of 1,250 is priced once in 63 requests, whatever its order (it took 63 for each of seven rounds)", async () => {
  const all = Array.from({ length: 1250 }, (_, i) => `S${(i * 7919) % 100_003}`);
  const urls: string[] = [];
  const asked: string[] = [];
  const client = new LaneClient(async (url) => {
    urls.push(url);
    const s = new URL(url, "http://x").searchParams.get("s")!.split(",");
    asked.push(...s);
    return answer(200, { quotes: s.map((id) => ({ id })), fetchedAt: 5, missing: [], failed: [], refused: false });
  });
  for (let i = 0; i < all.length; i += 200) await client.snapshot(all.slice(i, i + 200));
  assert.equal(urls.length, 63);
  assert.deepEqual([...asked].sort(), [...all].sort(), "each symbol asked once, none twice");
  assert.deepEqual([...asked.slice(0, 20)].sort(), [...all.slice(0, 20)].sort(), "the page's first symbols go out first");
});

type Call = { url: string };
const answer = (status: number, body: unknown) => ({ ok: status >= 200 && status < 300, status, json: async () => body });

test("the browser merges group answers, keeps only wanted symbols, and marks a failed group's symbols failed", async () => {
  const wanted = Array.from({ length: 21 }, (_, i) => `S${String(i).padStart(2, "0")}`);
  const calls: Call[] = [];
  const client = new LaneClient(async (url) => {
    calls.push({ url });
    const s = new URL(url, "http://x").searchParams.get("s")!.split(",");
    if (s[0] === "S20") return answer(500, {});
    return answer(200, { quotes: [...s, "ZZ"].map((id) => ({ id, price: 1 })), fetchedAt: 5, missing: [], failed: [], refused: false });
  });
  const snap = await client.snapshot<{ quotes: Array<{ id: string }>; fetchedAt: number; missing: string[]; failed: string[]; refused: boolean }>(wanted);
  assert.equal(calls.length, 2);
  assert.deepEqual(snap.quotes.map((q) => q.id), wanted.slice(0, 20));
  assert.deepEqual(snap.failed, ["S20"]);
  assert.equal(snap.fetchedAt, 5);
});

test("a fast_lane_off answer latches the lane off for the visit; the page then uses its server functions", async () => {
  let n = 0;
  const client = new LaneClient(async () => {
    n++;
    return answer(404, { ok: false });
  });
  await assert.rejects(client.board("all"), LaneOff);
  assert.equal(client.off, true);
  await assert.rejects(client.snapshot(["A"]), LaneOff);
  assert.equal(n, 1, "no second request once off");
});
