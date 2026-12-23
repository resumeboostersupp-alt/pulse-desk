// bets12: the props graders' pacing (kalshi-grade-pace.ts). Cause: the props-agree grader asked Kalshi about every open
// unit on every run and a Kalshi 429 read as "grading failed" for a new reason on /api/health. In-memory Postgres, a
// fake exchange; no network. Times are relative to the clock, so the suite runs the same 120 days ahead.
import "../../scripts/no-real-fetch.mjs"; // audit16: no request leaves the machine (scripts/fetch-guard.test.mjs)
import { test } from "node:test";
import assert from "node:assert/strict";
import { aliasImports, migratedDb } from "./test-pglite.ts";
import { noteState, splitFailures } from "./collector-budget.ts";
import { GRADE_ASK_GAP_MS, kalshiWaitReason, partialNote } from "./kalshi-grade-pace.ts";

const now = Date.now();
const iso = (ms: number) => new Date(ms).toISOString();

async function seeded(kind: "props-agree" | "props-book", tickers: string[]) {
  const sql = await migratedDb();
  for (const [i, t] of tickers.entries()) {
    await sql`insert into estimates (kind, subject, slot, due_at, quoted, detail) values (${kind}, ${`s${i}`}, 'unit', ${iso(now - 86400_000)}::timestamptz, 0.5, ${JSON.stringify({ ticker: t })}::jsonb)`;
  }
  return sql;
}

test("Kalshi's own wait signals are named; anything else is not", () => {
  assert.equal(kalshiWaitReason(new Error("Kalshi 429")), "Kalshi asked us to wait (429)");
  assert.equal(kalshiWaitReason(new Error("Kalshi is cooling off after a refusal")), "Kalshi is cooling off");
  assert.equal(kalshiWaitReason(new Error("Kalshi queue is full")), "Kalshi's queue was full");
  assert.equal(kalshiWaitReason(new Error("Kalshi 500")), null);
  assert.equal(kalshiWaitReason(new Error("relation does not exist")), null);
});

test("the partial note is a step cut short on /api/health, not a failure for a new reason", () => {
  const note = partialNote("props agree", 0, "Kalshi asked us to wait (429)");
  assert.equal(noteState(note), "degraded");
  assert.deepEqual(splitFailures(`${note} (3.1 s)`).fresh, []);
  // The note the deployed collector kept at 14:39Z on 2026-12-22, before this change: a new failure.
  assert.equal(splitFailures("props agree grading failed: Kalshi 429 (3.1 s)").fresh.length, 1);
});

// audit13: the graders ask in lists of 60 (readSettlements), so a mock answers a list: every asked ticker with `market`.
const listed = (path: string) => decodeURIComponent(new URL(`https://x${path}`).searchParams.get("tickers") ?? "").split(",").filter(Boolean);
const answerAll = (market: object) => async (path: string) => ({ markets: listed(path).map((ticker) => ({ ticker, ...market })) });

test("props agree: a 429 part-way keeps what was graded and says partial; a unit asked within the hour is not asked again", async () => {
  aliasImports();
  const { gradePropsAgree } = await import("./props-agree.server.ts");
  const sql = await seeded("props-agree", ["A", "B", "C"]);
  const asked: string[] = [];
  const refusing = async (path: string) => {
    asked.push(path);
    throw new Error("Kalshi 429");
  };
  const note = await gradePropsAgree(sql, { now, kalshi: refusing });
  assert.equal(note, "props agree graded 0; partial: Kalshi asked us to wait (429), the rest wait for the next run");
  assert.equal(noteState(note), "degraded");
  assert.equal(asked.length, 1, "three tickers, one request");
  // None was answered, so all three are asked next run, in one request.
  const waitingAnswer = answerAll({ result: "", status: "active" });
  const waiting = async (path: string) => {
    asked.push(path);
    return waitingAnswer(path);
  };
  asked.length = 0;
  assert.equal(await gradePropsAgree(sql, { now: now + 60_000, kalshi: waiting }), "props agree graded 0");
  assert.equal(asked.length, 1);
  assert.deepEqual(listed(asked[0]).sort(), ["A", "B", "C"]);
  // All were checked a minute ago: within the hour nobody is asked.
  asked.length = 0;
  assert.equal(await gradePropsAgree(sql, { now: now + 30 * 60_000, kalshi: waiting }), "props agree graded 0 (nothing due)");
  assert.equal(asked.length, 0);
  // After the gap they are asked again.
  assert.equal(await gradePropsAgree(sql, { now: now + 60_000 + GRADE_ASK_GAP_MS + 1000, kalshi: waiting }), "props agree graded 0");
  assert.equal(asked.length, 1);
  // Any other error still reads as failed.
  const broken = async () => {
    throw new Error("Kalshi 500");
  };
  assert.match(await gradePropsAgree(sql, { now: now + 3 * GRADE_ASK_GAP_MS, kalshi: broken }), /^props agree grading failed: Kalshi 500$/);
});

test("props agree: a ticker left out of Kalshi's list is checked and waits; it no longer fails the run (audit13)", async () => {
  aliasImports();
  const { gradePropsAgree } = await import("./props-agree.server.ts");
  const sql = await seeded("props-agree", ["GONE", "KEPT"]);
  const only = async () => ({ markets: [{ ticker: "KEPT", result: "yes", status: "settled" }] });
  assert.equal(await gradePropsAgree(sql, { now, kalshi: only }), "props agree graded 1");
  const [gone] = await sql<{ graded_at: string | null; checked: string | null }>`select graded_at, outcome->>'checkedAt' as checked from estimates where detail->>'ticker' = 'GONE'`;
  assert.equal(gone.graded_at, null);
  assert.ok(gone.checked, "checked, so it waits an hour behind the others");
});

test("props-book: the same rule", async () => {
  aliasImports();
  const { gradePropsBookLine } = await import("./props-book-line.server.ts");
  const sql = await seeded("props-book", ["X", "Y"]);
  const cooling = async () => {
    throw new Error("Kalshi is cooling off after a refusal");
  };
  const note = await gradePropsBookLine(sql, 40, { now, kalshi: cooling });
  assert.equal(note, "props-book graded 0; partial: Kalshi is cooling off, the rest wait for the next run");
  assert.deepEqual(splitFailures(note).fresh, []);
  let asks = 0;
  const waitingAnswer = answerAll({ result: "" });
  const waiting = async (path: string) => {
    asks += 1;
    return waitingAnswer(path);
  };
  assert.equal(await gradePropsBookLine(sql, 40, { now, kalshi: waiting }), "props-book graded 0");
  assert.equal(asks, 1, "two tickers, one request");
  assert.equal(await gradePropsBookLine(sql, 40, { now: now + 10 * 60_000, kalshi: waiting }), "props-book graded 0");
  assert.equal(asks, 1, "asked within the hour: not asked again");
  assert.equal(await gradePropsBookLine(sql, 40, { now: now + GRADE_ASK_GAP_MS + 60_000, kalshi: answerAll({ result: "no", status: "settled" }) }), "props-book graded 2");
});

test("pairs: the stored lists' Kalshi-Polymarket pairs, flagged for the hand check, read on the real schema", async () => {
  aliasImports();
  const { readPairs } = await import("./bets12-pairs.server.ts");
  const sql = await migratedDb();
  const day = 86400_000;
  const add = async (venue: string, id: string, key: string, closes: number, price: number) =>
    sql`insert into bets (venue, id, event_id, event, outcome, category, price, match_key, closes_at, seen_at) values (${venue}, ${id}, ${`e-${id}`}, 'Q', 'O', '', ${price}, ${key}, ${iso(closes)}::timestamptz, now())`;
  await add("kalshi", "K1", "fed cut | yes", now + 10 * day, 0.4);
  await add("polymarket", "P1", "fed cut | yes", now + 10 * day + 3600_000, 0.42);
  await add("kalshi", "K2", "gdp above 3 | yes", now + 5 * day, 0.3);
  await add("polymarket", "P2", "gdp above 3 | yes", now + 40 * day, 0.7);
  await add("kalshi", "K3", "x | y", now - day, 0.5); // closed: left out
  await add("polymarket", "P3", "x | y", now + day, 0.5);
  await add("kalshi", "K4", "", now + day, 0.5); // no key: never paired
  const r = (await readPairs(sql)) as { summary: { pairs: number; clean: number; flagged: Record<string, number> }; open: Record<string, number>; sample: Array<{ kalshi: string; flags: string[] }> };
  assert.equal(r.summary.pairs, 2);
  assert.equal(r.summary.clean, 1);
  assert.equal(r.summary.flagged["closes apart"], 1);
  assert.equal(r.summary.flagged["prices apart"], 1);
  assert.deepEqual(r.sample.find((x) => x.kalshi === "K2")?.flags, ["closes apart", "prices apart"]);
  assert.equal(r.open.kalshi, 3);
});

test("a pick's one line: status first, then its band's result after the fee, never firmer than the test", async () => {
  const { pickEvidenceLine } = await import("./bet-evidence.ts");
  const { bandOf } = await import("./bet-value.ts");
  const band = bandOf(0.93);
  const cell = (subject: string, n: number, result: number, verdict: string) => ({ venue: "kalshi", subject, band, n, questions: n, won: 0.9, wonLo: 0.88, wonHi: 0.92, price: 0.93, paid: 0.94, result, resultLo: result - 0.01, resultHi: result + 0.01, verdict, from: null, to: null });
  const rec = (state: string, cells: unknown[], passed: unknown[] = []) => ({ cells, a: { state, judgeOn: "2027-06-30", passed } }) as never;
  const sports = cell("Sports", 412, -0.011, "short");
  const all = cell("All", 3412, -0.008, "short");
  assert.match(pickEvidenceLine(rec("collecting", [sports, all]), "kalshi", "Sports", 0.93), /^Untested as an edge: its price-band test is collecting, judged 2027-06-30\. Our record: sides priced .* on Kalshi Sports made −1\.1¢ a share after the fee on 412 settled\.$/);
  // Too few in its own subject: the exchange's every-subject cell.
  assert.match(pickEvidenceLine(rec("collecting", [cell("Sports", 5, 0.2, "too few"), all]), "kalshi", "Sports", 0.93), /on Kalshi made −0\.8¢ a share after the fee on 3,412 settled/);
  assert.match(pickEvidenceLine(rec("collecting", []), "kalshi", "Sports", 0.93), /no settled side priced .* on Kalshi in our record yet/);
  assert.match(pickEvidenceLine(null, "kalshi", "Sports", 0.93), /^Untested as an edge/);
  // Passed elsewhere is not passed here.
  assert.match(pickEvidenceLine(rec("passed", [sports], [{ venue: "kalshi", subject: "Politics", band }]), "kalshi", "Sports", 0.93), /^Tested: did not pass in its price band/);
  assert.match(pickEvidenceLine(rec("passed", [sports], [{ venue: "kalshi", subject: "Sports", band }]), "kalshi", "Sports", 0.93), /^Tested: passed in its price band/);
  assert.match(pickEvidenceLine(rec("too few to tell", [sports]), "kalshi", "Sports", 0.93), /^Tested: too few to tell/);
});

test("no bet surface names a market's pick without its tested line, and none hard-codes one", async () => {
  const { readFileSync, readdirSync } = await import("node:fs");
  const dir = new URL("../components/", import.meta.url);
  const files = readdirSync(dir).filter((f) => f.endsWith(".tsx"));
  const naming = files.filter((f) => /Market's pick:/.test(readFileSync(new URL(f, dir), "utf8")) || />1 · Market's pick</.test(readFileSync(new URL(f, dir), "utf8")));
  assert.deepEqual(naming.sort(), ["bet-picks.tsx", "bet-value.tsx"], "a new surface naming a pick must be added here with its line");
  const picks = readFileSync(new URL("bet-picks.tsx", dir), "utf8");
  assert.match(picks, /w\.tested \?/, "the likeliest winners print the pick's line");
  assert.match(picks, /before the fee; untested as an edge/, "an older kept board still says what its figure is");
  const value = readFileSync(new URL("bet-value.tsx", dir), "utf8");
  assert.match(value, /Our record at this price/);
  assert.match(value, /a share after fees/);
  assert.match(value, /3 · Site's pick/);
  // The verdict badge never stands alone: every file that draws a bets VerdictBadge also prints the record line.
  for (const f of files) {
    const src = readFileSync(new URL(f, dir), "utf8");
    if (!/<VerdictBadge verdict=/.test(src)) continue;
    assert.ok(/<VerdictLines verdict=|verdict\.record/.test(src), `${f} draws a bets verdict without its record line`);
  }
  const ledger = readFileSync(new URL("../lib/outside-ledger.server.ts", import.meta.url), "utf8");
  assert.match(ledger, /pickEvidenceLine\(/);
});
