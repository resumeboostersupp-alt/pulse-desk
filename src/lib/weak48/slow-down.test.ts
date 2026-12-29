// weak48: a host that only asks for fewer requests is waited out for what it asks, by every reader together, and the
// requests of all server processes share one pace. Made-up answers only; an in-memory database.
import "../../../scripts/no-real-fetch.mjs";
import test, { beforeEach } from "node:test";
import assert from "node:assert/strict";
import { loadFeed } from "../feed-cache.server.ts";
import { gateHolds, noteAnswer, oldPauseLapsed, onlySlowDown, resetStoredPauses, storedHold, storedUntil } from "../ingest/stored-pauses.ts";
import { takeTurn, TURN_GAP_MS } from "../ingest/turn.server.ts";
import { meteredFetch, NetMeter } from "../net-meter.ts";
import { takeGnews } from "../outside/gnews-quota.ts";
import { retryAfterMs } from "../polite-fetch.ts";
import { migratedDb } from "../test-pglite.ts";

const H = 3_600_000;
beforeEach(() => resetStoredPauses());
const answering = (make: () => Response) => {
  let sent = 0;
  return { f: meteredFetch((async () => (sent++, make())) as typeof fetch, new NetMeter(), true), sent: () => sent };
};
const settle = () => new Promise((r) => setTimeout(r, 20));

test("a rate limit with no wait of its own doubles from an hour to a day; a good answer starts it again", () => {
  let t = Date.now();
  for (const h of [1, 2, 4, 8, 16, 24, 24]) {
    noteAnswer("limit.example", 429, false, t);
    assert.equal(storedUntil("limit.example"), t + h * H);
    t += h * H;
  }
  noteAnswer("limit.example", 200, false, t);
  noteAnswer("limit.example", 429, false, t + 1);
  assert.equal(storedUntil("limit.example"), t + 1 + H);
});

test("a wait the host names is obeyed in full, short or longer than a day", () => {
  const t = Date.now();
  noteAnswer("short.example", 429, false, t, 1_000);
  assert.equal(storedUntil("short.example"), t + 1_000);
  assert.equal(retryAfterMs(String(3 * 86_400), t), 3 * 24 * H);
  noteAnswer("long.example", 429, false, t, 3 * 24 * H);
  assert.equal(storedUntil("long.example"), t + 3 * 24 * H);
});

test("no reader keeps a day of its own on top of the gate's wait for a rate limit; for a 403 it still does", () => {
  assert.equal(gateHolds("limit.example", 429), false, "the gate holds nothing yet");
  noteAnswer("limit.example", 429, false);
  assert.equal(gateHolds("limit.example", 429), true);
  noteAnswer("ban.example", 403, false);
  assert.equal(gateHolds("ban.example", 403), false);
  assert.equal(oldPauseLapsed(["limit.example"], { status: 429 }), true);
  assert.equal(oldPauseLapsed(["limit.example"], { status: 429, own: true }), false);
  assert.equal(oldPauseLapsed(["limit.example"], { status: 403 }), false);
  assert.equal(oldPauseLapsed(["limit.example"], {}), false, "an unknown status is not taken for a rate limit");
  assert.equal(gateHolds("api.elections.kalshi.com", 429), false, "an exchange's rate limit is its pacer's");
  assert.equal(onlySlowDown("limit.example", 429, "slow down"), true);
  assert.equal(onlySlowDown("limit.example", 429, "unusual traffic"), false);
  assert.equal(onlySlowDown("limit.example", 403, "slow down"), false);
  assert.equal(onlySlowDown("limit.example", 429, "slow down", false), false, "a reader handed its own fetch keeps its own memory");
});

test("a rate limit whose page is a bot check holds the host as a bot check: a day, then the integrator", async () => {
  const bot = answering(() => new Response("<html>Our systems have detected unusual traffic</html>", { status: 429 }));
  assert.equal((await bot.f("https://check.example/a")).status, 429);
  await settle();
  assert.match(storedHold("check.example")!, /a bot check/);
  assert.ok(storedUntil("check.example")! - Date.now() > 23 * H);
  const plain = answering(() => new Response("slow down", { status: 429 }));
  await plain.f("https://plain.example/a");
  await settle();
  assert.match(storedHold("plain.example")!, /answer 429/);
});

test("a shared feed is read again when the gate's hour ends, not a day later", async () => {
  const sql = await migratedDb();
  let status = 429;
  const real = globalThis.fetch;
  const realNow = Date.now;
  const spec = { key: "feed:weak48-test", source: "A test feed", refreshMs: H, read: async (get: (u: string) => Promise<unknown>) => ((await get("https://feed.example/x")) ? 1 : null) };
  globalThis.fetch = meteredFetch((async () => new Response("{}", { status })) as typeof fetch, new NetMeter(), true);
  try {
    const now = Date.now();
    const first = await loadFeed(spec as never, { sql, now } as never);
    assert.match(first.note!, /asked again after a short wait/);
    const [row] = await sql<{ value: { pausedAt?: number } }>`select value from kv where key = 'feed:weak48-test'`;
    assert.equal(row.value.pausedAt, undefined, "no day of the feed's own is written");
    await settle();
    assert.equal((await loadFeed(spec as never, { sql, now: now + H / 2 } as never)).data, null, "not inside the hour");
    // The hour is over, and the half hour in which one process tests the host for all (this test has no shared store).
    Date.now = () => realNow() + 1.6 * H;
    status = 200;
    const back = await loadFeed(spec as never, { sql, now: now + 1.6 * H } as never);
    assert.equal(back.data, 1, back.note ?? "");
  } finally {
    globalThis.fetch = real;
    Date.now = realNow;
  }
});

test("turns are given out one gap apart, whoever asks; a line too long gives none", async () => {
  const sql = await migratedDb();
  const waits = await Promise.all([1, 2, 3].map(() => takeTurn(sql, "gnews", 60_000)));
  const sorted = waits.map(Number).sort((a, b) => a - b);
  assert.equal(sorted[0], 0);
  assert.ok(sorted[1] > 500 && sorted[1] <= TURN_GAP_MS.gnews, `second ${sorted[1]}`);
  assert.ok(sorted[2] > 2_000 && sorted[2] <= 2 * TURN_GAP_MS.gnews, `third ${sorted[2]}`);
  const before = await sql`select value from kv where key = 'turn:gnews'`;
  assert.equal(await takeTurn(sql, "gnews", 0), null);
  assert.deepEqual(await sql`select value from kv where key = 'turn:gnews'`, before, "nothing was taken");
  assert.equal(await takeTurn(sql, "marketstack", 0), 0, "one provider's line is not another's");
  await sql`update kv set value = to_jsonb(1) where key = 'turn:gnews'`;
  assert.equal(await takeTurn(sql, "gnews", 0), 0, "after a quiet while there is no wait");
  const down = (async () => { throw new Error("down"); }) as never;
  assert.equal(await takeTurn(down, "gnews", 0), 0);
});

test("two GNews callers in two processes ask at least 1.4 seconds apart", async () => {
  const sql = await migratedDb();
  const at: number[] = [];
  await Promise.all([0, 1].map(async () => { assert.equal(await takeGnews(Date.now(), sql), true); at.push(Date.now()); }));
  assert.ok(Math.abs(at[1] - at[0]) >= 1_300, `${Math.abs(at[1] - at[0])} ms apart`);
});
