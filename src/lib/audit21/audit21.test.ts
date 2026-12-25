// audit21 (audit track round 10 of 30, 2026-12-24): the owner's two yes items and audit20's ranked list. Run through
// scripts/audit21-suite.test.mjs (no-real-fetch preloaded). No test reads a live results state or assumes another
// round's merge: each builds its own rows, books and notes, or reads a file this round wrote.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { BOOK_MIN_LEFT_MS, bookOrder, bookWords, DEPTH_READS_BEFORE, LISTED_PAIRS, readBooks, type WayTop } from "./gap-books.ts";
import { pauseSample, SAMPLE_CHARS } from "./pause-sample.ts";
import { crossAtSize, fieldAtSets, fieldFee, ladderFee, legFee, LIST_CONTRACTS, pairBest, pairContracts, sideContracts } from "../bets-strategy.ts";
import { ladderLocked } from "../audit19/ladder-lock.ts";
import { ladderLogRow } from "../audit20/gap-rows.ts";
import { crossGap, sumCheck } from "../bets-board.ts";
import { compareGaps } from "../audit16/gap-recompute.ts";
import { backOffWhy, failedClause, laneVerdict, reEnableAnswer, replayLaneRows, type StoredLaneRow } from "../jobs/lane-verdict.ts";
import { noteState } from "../collector-budget.ts";
import { sumCounts, BUCKET_MS, type KeptCounts } from "../exchange-pacer.ts";
import { pauseTimes } from "../source-watch.ts";

const read = (p: string) => readFileSync(new URL(`../../../${p}`, import.meta.url), "utf8");
const near = (a: number, b: number, what = "") => assert.ok(Math.abs(a - b) < 1e-9, `${what} ${a} is not ${b}`);

// ------------------------------------------------------------------ Data (owner item 1): every listed gapped pair's book

test("the gap check orders every listed pair with a live gap for a book read, not only the top twelve", () => {
  // 60 listed pairs, 50 with a live gap (top-of-book gap times the smaller size decides the order).
  const ways: Array<[string, WayTop]> = Array.from({ length: LISTED_PAIRS }, (_, i) => [`P${i}`, { yesAsk: 0.4, noBid: i < 50 ? 0.4 + 0.001 * (i + 1) : 0.39, yesSize: 10 + (i % 7), noSize: 20 }]);
  const order = bookOrder(ways);
  assert.equal(order.length, 50, "every gapped pair");
  assert.ok(order.length > DEPTH_READS_BEFORE);
  const worth = (k: string) => {
    const w = ways.find(([x]) => x === k)![1];
    return (w.noBid - w.yesAsk) * Math.min(w.yesSize ?? 1, w.noSize ?? 1);
  };
  for (let i = 1; i < order.length; i++) assert.ok(worth(order[i - 1]) >= worth(order[i]), "most worth first");
  // The old rule's twelve are the new order's first twelve.
  assert.deepEqual(order.slice(0, DEPTH_READS_BEFORE), bookOrder(ways, DEPTH_READS_BEFORE));
  assert.deepEqual(bookOrder([["x", { yesAsk: 0.5, noBid: 0.5, yesSize: 1, noSize: 1 }]]), [], "no gap, no read");
});

test("book reads stop at a refusal, at a request the pacer holds back, and at the check's own time", async () => {
  const order = ["A", "B", "C", "D", "E"];
  const asked: string[] = [];
  const refusedAt = await readBooks(order, async (k) => (asked.push(k), { refused: k === "C" }), () => 10_000);
  assert.deepEqual(refusedAt, { wanted: 5, read: 2, stopped: "refused" });
  assert.deepEqual(asked, ["A", "B", "C"], "nothing asked after the refusal");
  assert.deepEqual(await readBooks(order, async (k) => ({ refused: false, skipped: k === "B" }), () => 10_000), { wanted: 5, read: 1, stopped: "pacer" });
  let left = 10_000;
  const timed = await readBooks(order, async () => ((left -= 4_000), { refused: false }), () => left);
  assert.deepEqual(timed, { wanted: 5, read: 3, stopped: "time" }, `stops below ${BOOK_MIN_LEFT_MS} ms`);
  assert.deepEqual(await readBooks(order, async () => ({ refused: false }), () => 10_000), { wanted: 5, read: 5, stopped: null });
  assert.equal(bookWords({ wanted: 5, read: 5, stopped: null }), "");
  assert.match(bookWords(refusedAt), /^Kalshi's whole book was read for 2 of the 5 pairs with a gap \(Kalshi refused a request\)/);
});

test("the book reads go through the exchange pacer: counted as /markets/*/orderbook, and a refusal pauses the host for the rest", async () => {
  const pacer = await import("../exchange-pacer.ts");
  const guard = await import("../bets-guard.ts");
  pacer.forgetPacer();
  guard.forgetRefusals();
  const real = globalThis.fetch;
  const sent: string[] = [];
  let answer = 200;
  globalThis.fetch = (async (url: string | URL) => {
    sent.push(String(url));
    return new Response(JSON.stringify({ orderbook_fp: { yes_dollars: [["0.40", "10"]], no_dollars: [["0.55", "12"]] } }), { status: answer, headers: { "content-type": "application/json" } });
  }) as typeof fetch;
  try {
    const K = "https://api.elections.kalshi.com/trade-api/v2";
    const ask = async (t: string) => {
      const got = await guard.getJson(`${K}/markets/${t}/orderbook?depth=25`, { timeoutMs: 5000, share: "other" });
      return { refused: guard.isRefusal(got.status), skipped: !!(got as { skipped?: boolean }).skipped && !guard.isRefusal(got.status) };
    };
    const first = await readBooks(["KX-A", "KX-B", "KX-C"], ask, () => 30_000);
    assert.deepEqual(first, { wanted: 3, read: 3, stopped: null });
    const counts = pacer.sumCounts([pacer.keptCounts()], Date.now()).kalshi;
    const day = counts.dayByPath.find((p) => p.path === "/markets/*/orderbook");
    const hour = counts.hourByPath.find((p) => p.path === "/markets/*/orderbook");
    assert.deepEqual(day, { share: "other", path: "/markets/*/orderbook", n: 3 });
    assert.deepEqual(hour, day, "the hour's shapes carry the same requests");
    answer = 429;
    const second = await readBooks(["KX-D", "KX-E", "KX-F"], ask, () => 30_000);
    assert.deepEqual(second, { wanted: 3, read: 0, stopped: "refused" });
    assert.equal(sent.length, 4, "after the 429 nothing more is sent");
    // Asked again at once: the host is cooling off, so the request is not sent at all.
    answer = 200;
    assert.equal((await readBooks(["KX-G"], ask, () => 30_000)).stopped, "refused");
    assert.equal(sent.length, 4);
  } finally {
    globalThis.fetch = real;
    pacer.forgetPacer();
    guard.forgetRefusals();
  }
});

test("checkLive reads a book for every ordered pair through getJson; the gap check's share fits the reads; the note's words are not a fault", () => {
  const src = read("src/lib/bets.server.ts");
  assert.doesNotMatch(src, /DEPTH_READS/);
  assert.match(src, /const order = bookOrder\(\[\.\.\.ways\.entries\(\)\]\);/);
  assert.match(src, /const got = await getJson\(`\$\{KALSHI\}\/markets\/\$\{encodeURIComponent\(pair\.ids\.kalshi\)\}\/orderbook\?depth=25`/);
  assert.match(src, /const listed = cross\.slice\(0, 60\);/, "the list holds LISTED_PAIRS");
  assert.equal(LISTED_PAIRS, 60);
  const limits = read("src/lib/function-limits.ts");
  assert.match(limits, /gaps: 45_000/);
  // 60 books at the pacer's 2.5 a second take 24 s; the live check gets the share less 6 s.
  assert.ok(45_000 - 6_000 > (LISTED_PAIRS / 2.5) * 1000);
  for (const why of ["after a refusal", "no pacer turn", "the check's time"]) {
    const note = `gaps: 3 open, Kalshi books 10 of 40 (the rest on the best price: ${why})`;
    assert.notEqual(noteState(note), "failed", note);
  }
  assert.equal(noteState("gaps: 28 open, Kalshi books 40 of 40"), "ok");
});

// ------------------------------------------------------------------ Formulas (owner item 2): one figure everywhere

test("list, board, ladder and field agree: every figure is one order of up to 100 a side at the published fee", () => {
  assert.equal(LIST_CONTRACTS, 100);
  for (const n of [null, undefined, 0, 0.5, 1, 7, 99, 100, 101, 5000]) assert.equal(sideContracts(n), pairContracts(null, n), String(n));
  assert.equal(sideContracts(250), 100);
  assert.equal(sideContracts(37), 37);
  assert.equal(sideContracts(null), 100);
  let checked = 0;
  for (const rate of [0.035, 0.07, null]) {
    for (let a = 0.03; a < 0.97; a += 0.047) {
      for (const gap of [0.005, 0.012, 0.03]) {
        const b = a + gap;
        if (!(b < 0.99)) continue;
        // A ladder pair on Kalshi: Yes on the easier at a, No on the harder at 1 - b. Per pair at 100 a side:
        const ladder = gap - ladderFee("kalshi", a, rate, b, rate, LIST_CONTRACTS);
        const want = gap - (legFee("kalshi", a, rate, 100) + legFee("kalshi", 1 - b, rate, 100));
        near(ladder, want, "ladder");
        // audit19's "locks in" on 100 pairs is 100 of the same per-pair figure.
        const locked = ladderLocked("kalshi", a, rate, b, rate, 100)!;
        assert.ok(Math.abs(locked - 100 * ladder) < 1e-5, `locked ${locked} vs ${100 * ladder}`);
        // A cross pair at the same prices (Yes on Kalshi at a, No on Polymarket at 1 - b): the list (crossAtSize), the
        // board (crossGap) and pairBest are one figure, at 100 a side.
        const list = crossAtSize(a - 0.01, a, rate, b, b + 0.01, 0.02)!;
        const board = crossGap({ venue: "kalshi", price: a, bid: a - 0.01, ask: a, feeRate: rate }, { venue: "polymarket", price: b, bid: b, ask: b + 0.01, feeRate: 0.02 } as never);
        const best = pairBest({ venue: "kalshi", bid: a - 0.01, ask: a, feeRate: rate }, { venue: "polymarket", bid: b, ask: b + 0.01, feeRate: 0.02 }, 100)!;
        near(list.net, best.pays, "list vs pairBest");
        near(board.afterFees!, best.pays, "board vs pairBest");
        // The way that pays here (Yes on Kalshi at a, No on Polymarket at 1 - b) is the published fee on 100 a leg.
        near(best.pays, Math.max(1 - (a + legFee("kalshi", a, rate, 100) + (1 - b) + legFee("polymarket", 1 - b, 0.02, 100)), 1 - (1 - (a - 0.01) + legFee("kalshi", 1 - (a - 0.01), rate, 100) + b + 0.01 + legFee("polymarket", b + 0.01, 0.02, 100))), "pairBest");
        // A field of three Nos on Kalshi: the list's figure on 100 sets equals fieldAtSets on 100 sets, and the board's
        // Yes-sum check carries the same per-contract fee on 100 of each.
        const legs = [{ bid: b, rate }, { bid: 0.5, rate }, { bid: 0.2, rate }];
        const fieldNet = legs.reduce((s, l) => s + l.bid, 0) - 1 - fieldFee("kalshi", legs, LIST_CONTRACTS);
        near(fieldNet, fieldAtSets("kalshi", legs, 100)!.net, "field");
        const sc = sumCheck("kalshi", [{ id: "x", outcome: "X", price: a, bid: null, ask: a, feeRate: rate }, { id: "y", outcome: "Y", price: 0.3, bid: null, ask: 0.3, feeRate: rate }]);
        near(sc.asksAfterFees!, a + 0.3 + legFee("kalshi", a, rate, 100) + legFee("kalshi", 0.3, rate, 100), "board sum");
        checked++;
      }
    }
  }
  assert.ok(checked > 100, `${checked}`);
});

test("a ladder with 250 pairs on offer shows its 100-a-side figure; the record still logs all 250, and an older kept check logs as it did", () => {
  // Kalshi index ladder, rate 0.035: easier ask 40c, harder bid 42c (audit19's example), 250 on offer.
  const shares = 250;
  const contracts = sideContracts(shares);
  const net = 0.02 - ladderFee("kalshi", 0.4, 0.035, 0.42, 0.035, contracts);
  const net1 = 0.02 - ladderFee("kalshi", 0.4, 0.035, 0.42, 0.035);
  assert.ok(net > 0 && !(net1 > 1e-9), `100 a side pays (${net}), one contract a side is eaten (${net1})`);
  const locked = ladderLocked("kalshi", 0.4, 0.035, 0.42, 0.035, contracts)!;
  const lockedAll = ladderLocked("kalshi", 0.4, 0.035, 0.42, 0.035, shares)!;
  assert.ok(locked > 0 && lockedAll > locked);
  assert.deepEqual(ladderLogRow({ gap: 0.02, net, net1, shares, locked, lockedAll }), { profit: lockedAll, outlay: shares - lockedAll });
  // A check kept before audit21 (no lockedAll, no net1): logged from its own locked and net, as then.
  assert.deepEqual(ladderLogRow({ gap: 0.02, net: 0.01, shares: 50, locked: 0.15 }), { profit: 0.15, outlay: 49.85 });
  // Without a size (Polymarket): the record keeps the one-contract figure.
  assert.deepEqual(ladderLogRow({ gap: 0.03, net: 0.012, net1: 0.01, shares: null }), { profit: 0.01, outlay: 0.97 });
  const src = read("src/lib/bets.server.ts");
  assert.match(src, /const fee = ladderFee\(pair\.easy\.venue, pair\.easy\.ask, pair\.easy\.rate, pair\.hard\.bid, pair\.hard\.rate, LIST_CONTRACTS\);/);
  assert.match(src, /const fee = fieldFee\(String\(row\.venue\), legs, LIST_CONTRACTS\);/);
  assert.match(src, /const contracts = sideContracts\(sets\);/);
  // audit22 (register 2026-12-25-audit22-gap-fields-at-sets): the field record moved to audit22/record-rows.ts; a field
  // with one set or no known size still logs the one-set figure times its sets (audit22.test.ts pins the rest).
  assert.match(read("src/lib/audit22/record-rows.ts"), /profit: sets \* net1, outlay: sets \* \(live\.outlay1 \?\? live\.outlay\)/);
  const page = read("src/components/bet-gaps.tsx");
  assert.match(page, /const net = live \? live\.net : field\.net;/);
  assert.doesNotMatch(page, /live\.atSets\?\.net \?\? live\.net/);
  assert.match(read("src/components/bet-board.tsx"), /with the fees on 100 of each\./);
});

test("the gap check's fields are checked at 100 sets, and it counts fields eaten on one set that pay on 100", () => {
  // Ten Kalshi Nos at 11c bids (audit16's example) and a richer field.
  const legs = Array.from({ length: 3 }, () => 0.36);
  const rate = 0.07;
  const sum = legs.reduce((a, b) => a + b, 0);
  const at100 = sum - 1 - fieldFee("kalshi", legs.map((bid) => ({ bid, rate })), 100);
  const at1 = sum - 1 - fieldFee("kalshi", legs.map((bid) => ({ bid, rate })));
  const out = compareGaps([], [{ venue: "kalshi", event: "E", bids: legs, rates: legs.map(() => rate), sqlNet: at100, sqlNet1: at1, oldNet: sum - 1 }]);
  assert.deepEqual(out.fields.mismatches, []);
  assert.equal(out.fields.eatenOnOne, at100 > 1e-9 && !(at1 > 1e-9) ? 1 : 0);
  // The SQL twin is on 100 sets now.
  assert.match(read("src/lib/audit16/gap-recompute.server.ts"), /LEG_FEE_SQL\("venue", "1 - bid", "fee_rate", 100\)\} else 0 end\) as sql_net,/);
});

// ------------------------------------------------------------------ Grading: the hour's request shapes; the waiting count adds up

test("hourByPath counts only the last hour's shapes; dayByPath the day's", () => {
  const now = Date.parse("2026-12-24T19:30:00Z");
  const b = (ms: number) => String(Math.floor(ms / BUCKET_MS) * BUCKET_MS);
  const rows: KeptCounts[] = [{ buckets: { [b(now - 20 * 60_000)]: { kalshi: { other: 5, "@other /markets?event_ticker&status": 5 } }, [b(now - 5 * 3600_000)]: { kalshi: { other: 9, "@other /markets?event_ticker&status": 9 } } }, retry: {} }];
  const k = sumCounts(rows, now).kalshi;
  assert.deepEqual(k.dayByPath, [{ share: "other", path: "/markets?event_ticker&status", n: 14 }]);
  assert.deepEqual(k.hourByPath, [{ share: "other", path: "/markets?event_ticker&status", n: 5 }]);
  assert.equal(k.hour, 5);
});

test("the grading finding names the bets closed too recently to ask, so its three parts add up to the waiting count", async () => {
  const { judgeBets } = await import("../bets-health.ts");
  const venue = { waiting: 1313, waitingOverDay: 1194, oldestWaitHours: 560, gradedDay: 7239, waitingOnUs: 0, waitingOnExchange: 1291, oldestOnUsHours: null };
  const picture = { venues: { kalshi: venue, polymarket: { ...venue, waiting: 0, waitingOnExchange: 0, gradedDay: 0 } } };
  // judgeBets reads the whole picture; the rest comes from the empty one (no database).
  const { aliasImports } = await import("../test-pglite.ts");
  aliasImports();
  const { emptyPicture } = await import("../bets-health.server.ts");
  const p = emptyPicture(null);
  Object.assign(p.venues.kalshi, picture.venues.kalshi);
  Object.assign(p.venues.polymarket, picture.venues.polymarket);
  const f = judgeBets(p).find((x) => x.id === "kalshi-grading")!;
  assert.equal(f.text, "No Kalshi bet waits on this site's grading; 7,239 bets graded in the last day; 1,291 closed bets wait on Kalshi to settle (in review, disputed or still trading past their date); 22 bets closed in the last 3 hours are not yet due to be asked.");
});

// ------------------------------------------------------------------ Edges and records

test("lanes check: each 'would back off' names the clause behind it", () => {
  const slot = "2026-12-24T11:30:00Z";
  const rows: StoredLaneRow[] = [
    { job: "lane:bets", lane: "bets", slot, status: "failed", ms: 90_000, note: "lane bets: 1 step", attempt: 0, startedAt: slot } as StoredLaneRow,
    { job: "bets", lane: "bets", slot, status: "ok", ms: 90_000, note: "bets stored 100 Kalshi · gaps: 3 open · strategy failed: Upstream 500 · picks: 0", attempt: 0, startedAt: slot } as StoredLaneRow,
  ];
  const [c] = replayLaneRows(rows);
  assert.equal(c.wouldBackOff, true);
  assert.deepEqual(c.backOffWhy, ["bets: strategy failed: Upstream 500"]);
  assert.match(reEnableAnswer([c]).text, /the back-off rule would still fire: bets 2026-12-24T11:30:00Z \(bets\) \[bets: strategy failed: Upstream 500\]/);
  assert.equal(failedClause("a; b refused by x; c"), "b refused by x");
  const v = laneVerdict([{ name: "x", note: "boom failed", ran: true, threw: true }], true);
  assert.deepEqual(backOffWhy(v, [{ name: "x", note: "boom failed", ran: true, threw: true }]), ["x: it threw (boom failed)"]);
  assert.deepEqual(backOffWhy({ ...v, fresh: [] }, [], { count: 1, from: "api.weather.gov from lane bets watch@1" }), ["a lease taken over: api.weather.gov from lane bets watch@1"]);
  // A window that would not back off carries no reasons.
  const ok = replayLaneRows([{ ...rows[0], status: "ok" } as StoredLaneRow, { ...rows[1], note: "bets stored 100 Kalshi · gaps: 3 open" } as StoredLaneRow]);
  assert.equal(ok[0].wouldBackOff, false);
  assert.equal(ok[0].backOffWhy, undefined);
});

test("www.alphavantage.co is declared on the catalysts step and named as shared with the bets lane", async () => {
  const { STEP_PLAN, SHARED_HOSTS } = await import("../jobs/lanes.ts");
  assert.ok(STEP_PLAN.catalysts.hosts.includes("www.alphavantage.co"));
  assert.deepEqual([...SHARED_HOSTS["www.alphavantage.co"].lanes].sort(), ["bets", "stocks"]);
});

test("a manual pause keeps the answer's type and a 300-character sample, and a sample cannot move the pause's time", () => {
  const html = `<html><head><style>x{}</style><script>var a=1</script></head><body><h1>Too Many Requests</h1><p>${"slow down ".repeat(60)}</p></body></html>`;
  const s = pauseSample("text/html; charset=utf-8", html);
  assert.equal(s.type, "text/html; charset=utf-8");
  assert.ok(s.sample!.startsWith("Too Many Requests slow down"));
  assert.ok(s.sample!.length <= SAMPLE_CHARS);
  assert.doesNotMatch(s.sample!, /var a|x\{\}/);
  assert.deepEqual(pauseSample(null, ""), {});
  const dated = pauseSample("text/plain", "2027-06-01T00:00:00Z maintenance");
  assert.match(dated.sample!, /^text: 2027-06-01T00:00:00Z/);
  const rec = { status: 429, at: "2026-12-24T19:00:00.000Z", why: "answered 429", ...dated };
  assert.equal(pauseTimes(rec).at, Date.parse("2026-12-24T19:00:00.000Z"));
  for (const [file, line] of [
    ["src/lib/news-pipeline.server.ts", "why: r.refused, source: r.source.id, ...(r.sample ?? {}) };"],
    ["src/lib/bet-media/media.server.ts", 'why: refused, source: s.id, ...pauseSample(r.headers.get("content-type"), text) } });'],
    ["src/lib/supply-shock.server.ts", "newRefusal = { status: res.status, at: new Date(nowMs).toISOString(), why, ...pauseSample(ct, text) };"],
  ] as const) assert.ok(read(file).includes(line), file);
});

test("the register-wide false-discovery count over the register at its cutoff, dated, and named on the edge page", async () => {
  const { audit20RegisterFdr: f } = await import("./register-fdr-results.ts");
  const register = JSON.parse(read("research/register.json")).entries.filter((e: { id?: unknown }) => e && typeof e.id === "string");
  const at = register.findIndex((e: { id: string }) => e.id === f.registerId);
  assert.ok(at > 0);
  assert.equal(f.cutoffId, register[at - 1].id, "the entry just before it");
  assert.equal(f.registerEntries, at);
  assert.equal(f.m, f.edgeCells + f.addedAtOne);
  assert.ok(f.m >= 600 && f.m <= 700, `m ${f.m} inside the expected 600-700`);
  near(f.expectedByChance, Math.round(0.05 * f.judged * 1e4) / 1e4, "0.05 x J");
  assert.match(f.generatedAt, /^\d{4}-\d{2}-\d{2}$/);
  const page = read("src/components/edge-summary.tsx");
  assert.match(page, /Counted again on \{R\.generatedAt\} across the whole register up to \{R\.cutoffId\}/);
  const { verdictFor } = await import("../test-ledger.ts");
  const v = await verdictFor(f.registerId, register);
  assert.equal(v.verdict, "descriptive record");
  assert.match(v.said ?? "", new RegExp(`Counted on ${f.generatedAt} over the register up to ${f.cutoffId}`));
  // The 2026-12-14 count stays as written.
  const { m6RegisterFdr } = await import("../m6-register-fdr-results.ts");
  assert.equal(m6RegisterFdr.registerId, "2026-12-14-m6-register-wide-fdr");
});
