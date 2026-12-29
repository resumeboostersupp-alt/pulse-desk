// learn5 item 2: one helper decides a rating's words from the register verdicts. tests1 (2026-12-29): a pass counts only
// for the rule and the market its own test judged. Every board is walked with made-up verdicts: passed, failed, running,
// missing. A new board, or a board pointed at a test of another rule or market, fails here.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { LEDGER, type RegisterEntry, type Verdict } from "./test-ledger.ts";
import {
  BOARD_RECORDS, JUDGED, LEAN_WORD, NOT_PROVEN, PROVEN_WORD, boardOfAsset, boardOfKind, boardOfListing, modelRatingWords, ratingWords, recordFor, verdictWord,
  type Board, type BoardRecord, type Call, type MarketId, type RuleId,
} from "./rating-words.ts";

const root = fileURLToPath(new URL("../../", import.meta.url));
const register = (JSON.parse(readFileSync(`${root}research/register.json`, "utf8")) as { entries: RegisterEntry[] }).entries;
const boards = Object.keys(BOARD_RECORDS) as Board[];
const venue = (b: Board) => b === "kalshi" || b === "polymarket";
const callsOf = (b: Board): Call[] => (venue(b) ? ["yes", "no"] : ["buy", "sell"]);
/** The kinds of bet a board can call, and one nobody has registered. */
const kindsOf = (b: Board): Array<string | null> => (venue(b) ? ["cross", "fair", "history", "ladder", "own", "a new kind", null] : [null]);
const OTHER: Verdict[] = ["did not pass", "running", "too few to tell", "void", "not yet run", "passed in part"];

/** What each board shows, written here by hand, apart from the code: the rule and the market. A new board must be added. */
const SHOWS: Record<Board, [RuleId, MarketId]> = {
  "stocks-indicator": ["strict-v1", "US stocks"], "stocks-wide": ["strict-v1", "US stocks"], "stocks-opps": ["strict-v1", "US stocks"], "stocks-best": ["strict-v1", "US stocks"],
  "stocks-model": ["wl-1", "US stocks"], "stocks-laggard": ["laggard-v1", "US stocks"], "stocks-swing": ["swing-setups-v1", "US stocks"], "stocks-value": ["value-v1", "US stocks"],
  funds: ["indicator-v1", "US funds and other listings"], futures: ["indicator-v1", "futures"], fx: ["indicator-v1", "FX"], crypto: ["indicator-v1", "coins"],
  kalshi: ["bets5-v1", "Kalshi"], polymarket: ["bets5-v1", "Polymarket"],
};
/** The register's own words that name each rule and market: an entry JUDGED lists must hold them. */
const RULE_TEXT: Record<RuleId, RegExp> = {
  "strict-v1": /strict-v1/, "indicator-v1": /asset-signal\.ts indicatorRule/, "wl-1": /version wl-1/, "laggard-v1": /likely laggard/i,
  "swing-setups-v1": /swing-setups/, "value-v1": /VALUE_RULE/, "bets5-v1": /bet-verdict\.ts verdictFor and VERDICT_RULE/, "bets6-ladder-v1": /LADDER/,
};
const MARKET_TEXT: Record<MarketId, RegExp> = {
  "US stocks": /stock/i, "US funds and other listings": /\bfunds?\b.*(judged|graded)/i, futures: /futures/i, FX: /\bFX\b|currenc/i, coins: /\bcoins?\b/i, Kalshi: /Kalshi/, Polymarket: /Polymarket/,
};

/** The faults of a board's record: another rule, another market, or no entry JUDGED. Empty when it matches or has none. */
function faults(b: Pick<BoardRecord, "market" | "rule" | "forward" | "sell" | "kinds">): string[] {
  const out: string[] = [];
  for (const [side, s] of [["main", b], ["sell", b.sell], ...Object.entries(b.kinds ?? {})] as Array<[string, { rule: RuleId; forward: string | null } | undefined]>) {
    if (!s?.forward) continue;
    const j = JUDGED[s.forward];
    if (!j) out.push(`${side}: ${s.forward} is not in JUDGED`);
    else {
      if (j.rule !== s.rule) out.push(`${side}: shows ${s.rule}, its test judges ${j.rule}`);
      if (!j.markets.includes(b.market)) out.push(`${side}: on ${b.market}, its test judges ${j.markets.join(", ")}`);
    }
  }
  return out;
}

test("every board shows the rule and market written here, and its record judges that rule on that market", () => {
  assert.deepEqual([...boards].sort(), Object.keys(SHOWS).sort(), "a new board is written down here with its rule and market");
  for (const b of boards) {
    assert.deepEqual([BOARD_RECORDS[b].rule, BOARD_RECORDS[b].market], SHOWS[b], b);
    assert.deepEqual(faults(BOARD_RECORDS[b]), [], b);
  }
  // Planted: the two faults this replaced, and a board nobody wrote an entry for.
  assert.match(faults({ rule: "strict-v1", market: "US stocks", forward: "2026-12-14-signals1-indicator-rule-forward" }).join(), /shows strict-v1, its test judges indicator-v1/);
  assert.match(faults({ rule: "indicator-v1", market: "coins", forward: "2026-12-14-signals1-indicator-rule-forward" }).join(), /on coins, its test judges US stocks/);
  assert.match(faults({ rule: "wl-1", market: "US stocks", forward: "2027-01-01-nobody" }).join(), /not in JUDGED/);
});

test("each entry in JUDGED is in the register and names its rule and markets there", () => {
  for (const [id, j] of Object.entries(JUDGED)) {
    const e = register.find((x) => x.id === id);
    assert.ok(e, `${id} is in the register`);
    const text = JSON.stringify(e);
    assert.match(text, RULE_TEXT[j.rule], `${id}: ${j.rule}`);
    for (const m of j.markets) assert.match(text, MARKET_TEXT[m], `${id}: ${m}`);
  }
  // The older rule's entry says itself that coins and futures are not judged.
  assert.match(JSON.stringify(register.find((x) => x.id === "2026-12-14-signals1-indicator-rule-forward")), /Coins and futures readings are recorded and described, not judged/);
});

for (const b of boards) {
  test(`${b}: the helper's verdicts are the ledger's`, async () => {
    const r = BOARD_RECORDS[b];
    for (const s of [r, r.sell, ...Object.values(r.kinds ?? {})]) {
      if (!s) continue;
      assert.equal(s.forward == null, s.forwardVerdict == null, `${b}: a verdict only with an entry`);
      if (s.forward) assert.equal((await LEDGER[s.forward].read(register)).verdict, s.forwardVerdict, `${b}: ${s.forward}`);
    }
    if (r.history) assert.equal((await LEDGER[r.history].read(register)).verdict, r.historyVerdict, `${b}: history verdict`);
  });

  test(`${b}: plain words only on a pass of its own record; every other verdict, and none, leans`, () => {
    for (const c of callsOf(b)) for (const kind of kindsOf(b)) {
      const at = `${b} ${c} ${kind}`;
      const rec = recordFor(b, c, kind);
      const now = ratingWords(b, c, { kind });
      if (rec?.verdict !== "passed") {
        assert.deepEqual([now.proven, now.word, now.note], [false, LEAN_WORD[c], NOT_PROVEN], at);
        assert.ok(rec ? now.why.includes(rec.id) : /^no test /.test(now.why), `${at}: ${now.why}`);
      }
      for (const v of OTHER) assert.equal(ratingWords(b, c, { verdict: v, kind }).proven, false, `${at} ${v}`);
      const ok = ratingWords(b, c, { verdict: "passed", kind });
      assert.deepEqual([ok.proven, ok.word, ok.note], rec ? [true, PROVEN_WORD[c], ""] : [false, LEAN_WORD[c], NOT_PROVEN], `${at}: a pass counts only with a record of its own`);
      // A rule named beside a stock's stricter BUY never makes that BUY plain.
      assert.equal(ratingWords(b, c, { passingRule: true, kind }).proven, BOARD_RECORDS[b].rule !== "strict-v1", at);
    }
  });
}

test("a made-up pass of one entry changes the words of the boards that show its rule on its market, and no other", () => {
  const changed = (id: string) => boards.flatMap((b) => callsOf(b).flatMap((c) => kindsOf(b).filter((k) => recordFor(b, c, k)?.id === id).map((k) => `${b} ${c}${k ? ` ${k}` : ""}`)));
  assert.deepEqual(changed("2026-12-14-signals1-indicator-rule-forward"), ["stocks-indicator sell"], "the older rule: its own sell side only, no BUY, no coin, future or currency");
  assert.deepEqual(changed("2026-12-27-buys1-strict-buy-forward"), ["stocks-indicator buy", "stocks-wide buy", "stocks-opps buy", "stocks-best buy"]);
  assert.deepEqual(changed("2026-12-14-bets5-verdict-forward"), ["kalshi yes cross", "kalshi yes fair", "kalshi no cross", "kalshi no fair", "polymarket yes cross", "polymarket yes fair", "polymarket no cross", "polymarket no fair"]);
  for (const id of ["2026-12-20-screener2-wide-indicator-forward", "2026-12-20-screener3-opportunities-forward", "2026-12-21-screener4-best-buys-forward"]) assert.deepEqual(changed(id), [], `${id} judges the older rule's names or their order, not the word`);
});

test("no word shown on 2026-12-29 changed: the badge, its note and its phrase, board by board", () => {
  // Written from the code before this change (54310a1ca), where every board of a call read the same.
  const BEFORE: Record<Call, [string, string, string]> = {
    buy: ["LEANS UP", "not a proven edge", "Leans up, not a proven edge"], sell: ["LEANS DOWN", "not a proven edge", "Leans down, not a proven edge"],
    yes: ["LEANS YES", "not a proven edge", "Leans yes, not a proven edge"], no: ["LEANS NO", "not a proven edge", "Leans no, not a proven edge"],
  };
  const day = BOARD_RECORDS["stocks-indicator"].forwardVerdict;
  for (const b of boards) for (const c of callsOf(b)) for (const kind of kindsOf(b)) {
    if (recordFor(b, c, kind)?.verdict === "passed") continue; // a later real pass is the ledger test's to show
    const w = ratingWords(b, c, { kind });
    assert.deepEqual([w.word, w.note, w.phrase], BEFORE[c], `${b} ${c} ${kind} (${day})`);
  }
});

test("a listing takes the board of what it is: a fund, a coin, a future and a currency never take a stock's", () => {
  assert.deepEqual(["stock", "adr", null, "etf", "preferred", "warrant"].map((k) => boardOfListing("stocks-wide", k)), ["stocks-wide", "stocks-wide", "stocks-wide", "funds", "funds", "funds"]);
  assert.deepEqual(["GC=F", "EURUSD=X", "BTC-USD", "SOL"].map(boardOfAsset), ["futures", "fx", "crypto", "crypto"]);
  assert.deepEqual(["equity", "crypto", "futures", "fx"].map(boardOfKind), ["stocks-indicator", "crypto", "futures", "fx"]);
  for (const b of ["funds", "crypto", "futures", "fx"] as const) assert.equal(verdictWord(b, true, { verdict: "passed" }), "LEANS UP", b);
});

test("every surface hands the word the board of its own market", () => {
  const src = (p: string) => readFileSync(`${root}${p}`, "utf8");
  assert.match(src("src/components/signal-card.tsx"), /const board: Board = older \? "funds" : shownBoard;/);
  assert.match(src("src/components/signals-today.tsx"), /<VerdictBadge size="sm" board=\{cell\.board\}/);
  assert.match(src("src/components/signals-today.tsx"), /board=\{assetSet\.has\(x\.s\) \? boardOfAsset\(x\.s\) : boardOfKind\(x\.kind\)\}/);
  // A stock's row keeps the full emphasis only for a pass of its own, never for another rule's.
  assert.match(src("src/components/signals-today.tsx"), /tested=\{x\.tested && x\.kind !== "equity"\}/);
  assert.match(src("src/components/commodities-round2.tsx"), /what="commodities" board="futures"/);
  assert.match(src("src/components/desk.tsx"), /what="coins"\s+board="crypto"/);
  assert.match(src("src/components/bet-verdict.tsx"), /kind: verdict\.kind/);
});

test("a passed history test alone does not make a live call proven", () => {
  assert.equal(ratingWords("stocks-model", "buy", { verdict: "running" }).proven, false);
});

test("the model rating: HOLD stays HOLD; BUY and SELL bands are qualified until its live record passes", () => {
  assert.deepEqual(modelRatingWords("HOLD"), { word: "HOLD — no reliable call", note: "" });
  assert.equal(modelRatingWords("STRONG BUY").note, "leans up, not a proven edge");
  assert.equal(modelRatingWords("SELL").note, "leans down, not a proven edge");
  assert.equal(modelRatingWords("BUY", "passed").note, "");
});
