// kpm194 (register 2027-01-01-kpm194-board-asks-once): a made-up Kalshi with the seven series, read for days by the run of today and by the
// one that keeps names. Every run must get the same answers, and no day more requests. The clock is passed in.
import assert from "node:assert/strict";
import { test } from "node:test";
import { ASKS, ease, emptyStore, inOrder, reader, revive, standBack, stepTable, type Ask, type Joined, type Soonest, type Store } from "./asks.ts";

const MIN = 60_000, HOUR = 60 * MIN, DAY = 24 * HOUR, T0 = Date.UTC(2027, 0, 1);
const SERIES = ["KXFEDDECISION", "KXCPIYOY", "KXU3", "KXAAAGASW", "KXRAINLAXM", "KXRAINPVDM", "KXGTEMP"];
type M = { ticker: string; event_ticker: string; close_time: string; price: number };
type Question = { event: string; opens: number; closes: number; /** contracts, with the time each is added */ of: Array<[string, number]>; /** closed before its time */ early?: number };
/** Each series: five questions that follow each other, the later ones already open beside the first; one ends a day, off the half hours. */
const BOOK: Record<string, Question[]> = Object.fromEntries(SERIES.map((s, i) => [s, [0, 1, 2, 3, 4].map((q) => {
  const event = `${s}-27JAN0${q + 1}`, closes = T0 + (1 + q) * DAY + i * 97 * MIN, opens = T0 - DAY;
  return { event, opens, closes, of: [5, 3, 4, 1].map((n, k): [string, number] => [`${event}-T${n}`, k === 3 ? T0 + 9 * HOUR + i * 31 * MIN : opens]), ...(i === 4 && q === 0 ? { early: closes - 5 * HOUR } : {}) };
})]));
const open = (q: Question, now: number) => now >= q.opens && now < (q.early ?? q.closes);
const contracts = (q: Question, now: number): M[] => (open(q, now) ? q.of.filter(([, from]) => now >= from).map(([ticker], k) => ({ ticker, event_ticker: q.event, close_time: new Date(q.closes).toISOString(), price: Math.round(now / MIN) * 10 + k })) : []);

type Kind = "takes" | "wrong" | "first" | "ignores" | "nothing" | "fails";
function exchange(kind: Kind, now: () => number, refuse: (nth: number) => boolean = () => false) {
  const all = Object.values(BOOK).flat(), log: string[] = [];
  let paused = false;
  const send = <T>(what: string, answer: () => T): T => {
    if (paused) throw new Error("Upstream cooling off after a refusal");
    log.push(what);
    if (refuse(log.length)) { paused = true; throw new Error("Upstream 429"); }
    return answer();
  };
  const ask: Ask<M> = {
    events: async (series) => send(series, () => (BOOK[series] ?? []).filter((q) => open(q, now())).map((q) => q.event)),
    markets: async (query, limit = 200) => send(query, () => {
      const names = query.replace("event_ticker=", "").split(","), of = (list: string[]) => list.flatMap((n) => all.filter((q) => q.event === n).flatMap((q) => contracts(q, now())));
      if (names.length === 1) return of(names);
      if (kind === "wrong") throw new Error("Upstream 400");
      if (kind === "fails") throw new Error("Upstream 502");
      if (kind === "nothing") return [];
      if (kind === "ignores") return Array.from({ length: limit }, (_, i) => ({ ticker: `X-${i}`, event_ticker: "X", close_time: "", price: 1 }));
      return of(kind === "first" ? names.slice(0, 1) : [...names].reverse());
    }),
  };
  return { ask, log };
}
/** One run: the climate series in turn, the other four at once, as the board does. */
async function run(read: (series: string) => Promise<Soonest<M>>): Promise<Record<string, Soonest<M> | string>> {
  const out: Record<string, Soonest<M> | string> = {}, one = async (s: string) => { out[s] = await read(s).catch((e: Error) => e.message); };
  for (const s of SERIES.slice(4)) await one(s);
  await Promise.all(SERIES.slice(0, 4).map(one));
  return out;
}
const today = (ask: Ask<M>) => async (s: string): Promise<Soonest<M>> => { const event = (await ask.events(s))[0] ?? null; return { event, markets: event ? await ask.markets(`event_ticker=${event}`) : [] }; };

async function days(kind: Kind, n = 4) {
  let store: Store = emptyStore();
  const perDay: number[] = [], runs: number[] = [];
  for (let i = 0; i < n * 48; i++) {
    const now = T0 + i * 30 * MIN + 8 * MIN, a = exchange("takes", () => now), b = exchange(kind, () => now);
    const r = reader<M>(store, b.ask, () => now), want = await run(today(a.ask)), got = await run(r.soonest);
    assert.deepEqual(got, want, `${kind}, run ${i}`);
    assert.equal(r.count().sent, b.log.length);
    assert.equal(r.count().before, a.log.length);
    store = revive(JSON.parse(JSON.stringify(r.done())));
    runs.push(b.log.length - a.log.length);
    perDay[Math.floor(i / 48)] = (perDay[Math.floor(i / 48)] ?? 0) + b.log.length;
  }
  return { perDay, runs, joined: store.joined, store };
}

test("four days, half hour by half hour: the same questions, contracts, order and fresh prices as today, and a sixth of the requests", async () => {
  const { perDay, runs, joined, store } = await days("takes");
  assert.equal(joined, "yes");
  for (const n of perDay) assert.ok(n <= 130, `${n} a day, 672 today`);
  assert.ok(Math.max(...runs) <= 0, "no run asks more than today");
  const last = store.days["2027-01-04"]!;
  assert.deepEqual([last.runs, last.sent, last.part], [48, perDay[3], 0]);
});

test("when Kalshi does not take several names, whatever it says instead, the answers stay the same and it is asked that way once", async () => {
  for (const kind of ["wrong", "first", "ignores", "nothing"] as const) {
    const { perDay, runs, joined } = await days(kind, 2);
    assert.equal(joined, "no" satisfies Joined, kind);
    for (const n of perDay) assert.ok(n <= 430, `${kind}: ${n} a day, 672 today`);
    assert.ok(Math.max(...runs) <= 1);
  }
  // A fault of theirs says nothing about the names: tried again in the next run, and still fewer requests than today.
  const { perDay, joined } = await days("fails", 2);
  assert.equal(joined, "untried");
  for (const n of perDay) assert.ok(n <= 480, `${n}`);
});

test("a refusal ends the run's requests; what was read stays, what was not is named, and no kept name is made younger", async () => {
  const at = T0 + 8 * MIN, first = exchange("takes", () => at), r0 = reader<M>(emptyStore(), first.ask, () => at);
  await run(r0.soonest);
  const had = revive(r0.done());
  for (const [later, refused] of [[30 * MIN, 1], [4 * HOUR, 3], [4 * HOUR, 6]] as const) {
    const now = at + later, x = exchange("takes", () => now, (n) => n === refused), r = reader<M>(had, x.ask, () => now), got = await run(r.soonest), store = r.done();
    assert.equal(x.log.length, refused, "nothing is sent after the refusal");
    const whole = SERIES.filter((s) => typeof got[s] !== "string");
    assert.deepEqual([...r.count().unread].sort(), SERIES.filter((s) => typeof got[s] === "string").sort());
    assert.deepEqual(store.unread, r.count().unread);
    assert.equal(store.days["2027-01-01"]!.part, 1);
    for (const s of SERIES) if (!whole.includes(s)) assert.deepEqual(store.kept[s], had.kept[s], s);
    for (const s of whole) assert.ok((got[s] as Soonest<M>).markets.every((m) => Math.floor(m.price / 10) === Math.round(now / MIN)), "a price is this run's or none");
  }
});

test("a contract added later stands last; what is stored wrongly is dropped; a name without a closing time is never used", () => {
  const m = (ticker: string) => ({ ticker });
  assert.deepEqual(inOrder([m("a"), m("new"), m("b")], ["b", "gone", "a"]).map((x) => x.ticker), ["b", "a", "new"]);
  for (const bad of [null, "x", [], { v: 2 }, { v: 1, kept: { KXU3: { at: 1, event: "OTHER-1", order: [] } } }, { v: 1, kept: { KXU3: null }, days: { x: 1 } }]) assert.deepEqual(revive(bad), emptyStore());
});

test("a name whose closing time is not known is asked for as today", async () => {
  const x = exchange("takes", () => T0), r = reader<M>({ ...emptyStore(), kept: { KXU3: { at: T0 - MIN, event: "KXU3-27JAN01", order: [], firstClose: null } } }, x.ask, () => T0);
  await r.soonest("KXU3");
  assert.deepEqual(x.log, ["KXU3", "event_ticker=KXU3-27JAN01"]);
});

test("the saved seconds: requests stand further apart until they are used up, and none goes later than it would have", () => {
  const e = ease();
  assert.equal(standBack(e, 1000), 0);
  e.owed = 13 * ASKS.gapMs;
  // Forty at once, each 400 ms behind the one before: 13 places earlier than today, and now a little apart.
  const waits = Array.from({ length: 40 }, () => standBack(e, 5000));
  for (const [i, w] of waits.entries()) { assert.ok(w <= 13 * ASKS.gapMs, `${w}`); if (i) assert.ok(w - waits[i - 1]! <= ASKS.easeMs && w >= waits[i - 1]!); }
  assert.equal(waits.at(-1), 13 * ASKS.gapMs);
  assert.equal(standBack(e, 60_000), 0);
});

test("the table of steps adds up", () => {
  assert.deepEqual(stepTable([{ step: "crowd", requests: 30, refusals: 1 }, { step: "bets", requests: 50, refusals: 0 }, { step: "crowd", requests: 40, refusals: 0 }]), [{ step: "crowd", runs: 2, requests: 70, most: 40, refusals: 1 }, { step: "bets", runs: 1, requests: 50, most: 50, refusals: 0 }]);
});
