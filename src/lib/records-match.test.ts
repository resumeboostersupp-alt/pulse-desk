// tests1: every "holds up" claim and every Track record row must cite entries that judge the thing its words name, against
// the baseline its words name. The weather correction once cited the official forecasts' record; the next such row fails here.
//   node --experimental-strip-types --test src/lib/records-match.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { HOLDS_UP, holdsUpView, liveLine, type HoldsUpEntry } from "./holds-up.ts";
import { CATALOGUE, buildBoard, skillText, type CatalogueRow } from "./leaderboard.ts";
import { looksOf } from "./algo10/calendar.ts";

const entries = (JSON.parse(readFileSync(new URL("../../research/register.json", import.meta.url), "utf8")) as { entries: Array<{ id: string } & Record<string, unknown>> }).entries;
const byId = new Map(entries.map((e) => [e.id, e]));
/** What an entry judges: its claim, its test and its bar. Not its `why`, which names other entries' subjects. */
const judges = (id: string): string => ["claim", "test", "passRule"].map((k) => byId.get(id)?.[k]).filter(Boolean).map((x) => (typeof x === "string" ? x : JSON.stringify(x))).join(" ");
const claimOf = (id: string): string => String(byId.get(id)?.claim ?? "");

/** The thing each row's words name, as its entries' CLAIM must name it. A new row needs a line here. */
const SUBJECT: Record<string, RegExp> = {
  "xasset-range": /cross-asset weekly and monthly ranges|HAR and EWMA.*wild/, "conformal-asset": /[Cc]lose 5 and 20 bars ahead|conformal 5- and 20-bar ranges/, "stock-fund-range": /weekly stock-fund range|stock-fund weekly range/,
  "price-12m": /12-month price range/, "price-12m-adaptive": /12-month range from conformal tables/, "conformal-stock": /close 5 and 20 sessions ahead|conformal 5- and 20-session stock ranges/,
  "drawer-interval": /80% interval|return interval/, "drawer-swing": /realised variance|expected 20-session swing/, "vol-panel": /[Pp]ooled-panel (HAR forecast|swing forecast)/, "swing-size": /SIZE of the next calendar week/,
  "catalyst-size": /catalyst (SIZE|size) score/, "swing-ranking": /stacked ensemble|swing ranking's chance/, "drawer-up5": /5% or 10% above entry|hit5/, "drawer-down5": /5% or 10% below entry|dd5/,
  revgrowth: /revenue is above the same quarter|revenue-continuation chances/, btc15: /Bitcoin 15-minute estimate/, explosive4: /BIG move \(25% either way|explosive4 chances/, "squeeze-v2": /squeeze-v2/,
  "earnings-beat": /beating analysts' profit forecast/, "crypto-drivers": /1, 7 and 30 days later|1-, 7- and 30-day direction/, drivers: /driver-engine readings|drivers ensemble/, "commodity-direction": /continue the move or reverse it/,
  "commodity-hp": /producers' hedging pressure/, ranker: /ranks US stocks by their next 5- or 20-session return/, "learn1-wl": /beating SPY after costs|beat SPY after costs/, regime: /market-state label|the market state on that day/,
  "nfl-game": /game model/, "weather-corrected": /per-station, per-season additive correction|station-corrected chance/,
};
/** The baseline a row's words name, as its entries must judge against it. Keyed by the words, so new words need a line. */
const BASELINE: Record<string, RegExp> = {
  "said 80 in 100": /80-in-100|80 (times )?in 100|80% (interval|coverage)|80 range/, "said one swing either way": /one expected swing/, "the plain recent swing (EWMA)": /EWMA/, "last period's swing and the long-run average": /last period's swing.*long-run average/,
  "the stock's own past report moves": /median past report move/, "its own history table (flat: the group rate)": /history table|out-of-sample table/, "the issued number against its history table": /history tables?|out-of-sample table/,
  "the side the price is on wins": /the side the price is on/, "the base rate": /base[- ]rate/, "said 80 in 100; the base rate": /BASE|base rate/, "same way as the move, and a coin flip": /coin flip.*same way as the move/,
  "the same model without it": /same model without/, "the average stock after costs": /average (qualifying )?stock/, "the share of all stocks that beat SPY after costs": /base-rate Brier/, "the range's coverage in each state": /in(side)? each state|coverage per state/,
  "the betting market": /the market('s|\b)/, "the uncorrected forecast": /uncorrected/,
};
/** Differences found on 2026-12-29 and listed for the owner, not mended here. One mended, or a new one, fails this test. */
const KNOWN: Record<string, string> = {
  "drawer-swing history baseline": "judged against the last 22 sessions' variance, not 'one swing either way'",
  "swing-ranking history baseline": "judged on the list's return against the average stock; the words name a history table",
  "drawer-up5 history baseline": "judged against the base rate", "drawer-down5 history baseline": "judged against the base rate",
  "revgrowth history baseline": "judged against the base rate and two growth rules",
  "revgrowth forward baseline": "judged against the base rate and persistence; the live figure shown is 2026-12-12-m5-chance-table-forward's",
  "squeeze-v2 forward baseline": "judged against the first version, not the base rate",
  "earnings-beat history baseline": "judged on companies with a good record against those with a poor one, not the base rate",
  "commodity-hp history baseline": "judged by the older entry's bar, not against the same model", "ranker history baseline": "judged top tenth against bottom tenth",
  "learn1-wl forward baseline": "judged on what its BUY names make against SPY",
};

function faults(rows: readonly CatalogueRow[]): string[] {
  const out: string[] = [];
  for (const c of rows) {
    for (const [part, id] of [["history", c.history], ["forward", c.forward]] as const) {
      if (!id) continue;
      if (!SUBJECT[c.id] || !SUBJECT[c.id].test(claimOf(id))) out.push(`${c.id} ${part} subject`);
      if (!BASELINE[c.baseline] || !BASELINE[c.baseline].test(judges(id))) out.push(`${c.id} ${part} baseline`);
    }
  }
  return out;
}

test("every Track record row cites entries that judge its subject against its baseline, but for the listed differences", () => {
  assert.deepEqual(faults(CATALOGUE).sort(), Object.keys(KNOWN).sort());
});

test("planted: the old weather row, a row with no line here, and a swapped record are each caught", () => {
  const w = CATALOGUE.find((c) => c.id === "weather-corrected")!;
  assert.deepEqual(faults([{ ...w, baseline: "the market price", forward: "2026-12-02-weather-forward-nbm" }]), ["weather-corrected history baseline", "weather-corrected forward subject", "weather-corrected forward baseline"]);
  assert.ok(faults([{ ...w, id: "brand-new" }]).length > 0);
  assert.ok(faults([{ ...CATALOGUE.find((c) => c.id === "vol-panel")!, forward: "2026-12-08-explosive4-forward" }]).length > 0);
});

/** What a "holds up" claim's words name, and against what, as its entry's claim must say both. */
const CLAIMS: Record<string, readonly RegExp[]> = {
  "conformal-stock": [/US stocks/, /5 and 20 sessions ahead about 80 times in 100/], "conformal-asset": [/funds, currencies, futures and coins/, /5 and 20 bars ahead about 80 times in 100/], "xasset-range": [/per asset class, weekly and monthly/, /CALIBRATED/],
  "stock-fund-range": [/repair of the weekly stock-fund range/, /calibrated/], "price-12m": [/12-month price range/, /about as often as it says/], "vol-panel": [/swing over the next 5 and 20 sessions/, /beats the EWMA/], regime: [/calm, mixed, stressed/, /range must be wider/],
  explosive4: [/25% either way within 10 sessions/, /better than the base rate/], "catalyst-size": [/earnings report/, /size of the report move/], "catalysts4-events": [/two-session reaction is 25% or more in either direction/, /larger than the share of ordinary/],
  "earnings-week-ranges": [/weekly stock range/, /holds less often in weeks that contain an earnings reaction/], "bb-squeeze-size": [/Bollinger width/, /same recent volatility/], "weather-correction": [/station-corrected|additive correction/, /uncorrected/], devig: [/power method/, /lower multi-outcome log loss/],
};
const claimFaults = (list: readonly HoldsUpEntry[]): string[] =>
  list.flatMap((e) => {
    const out = CLAIMS[e.id]?.every((re) => re.test(claimOf(e.registerId))) ? [] : [`${e.id} test`];
    if (e.live && "board" in e.live) { const b = e.live.board; if (b !== e.id || !CATALOGUE.some((c) => c.id === b)) out.push(`${e.id} live`); }
    if (e.live && "test" in e.live && !CLAIMS[e.id]?.every((re) => re.test(claimOf((e.live as { test: string }).test)))) out.push(`${e.id} live`);
    // A bare record kind has no entry to check, so each one is named here by hand.
    if (e.live && "kind" in e.live && `${e.id}:${e.live.kind}` !== "catalysts4-events:c4-explode") out.push(`${e.id} live`);
    return out;
  });

test("every 'holds up' claim's test and live record judge what the claim says; the old weather record is caught", () => {
  assert.deepEqual(claimFaults(HOLDS_UP), []);
  const w = HOLDS_UP.find((e) => e.id === "weather-correction")!;
  assert.deepEqual(claimFaults([{ ...w, live: { kind: "weather-fwd", what: "the weather forward record" } }]), ["weather-correction live"]);
  assert.deepEqual(claimFaults([{ ...w, live: { test: "2026-12-02-weather-forward-nbm", what: "x", judged: "2027-04-07" } }]), ["weather-correction live"]);
});

test("the correction's live line names its own test and day, says no figure early, and follows that test's verdict", () => {
  const w = HOLDS_UP.find((e) => e.id === "weather-correction")!;
  assert.ok(w.live && "test" in w.live);
  const id = w.live.test;
  assert.deepEqual(looksOf(byId.get(id) as never).map((l) => l.date), [w.live.judged], "the day is the entry's own");
  const line = (verdict: string | null) => liveLine(w.live!, [], [], verdict ? { [id]: { verdict, said: null } } : {});
  assert.equal(line("running").text, `Live: its own test (${id}) is judged once on 2027-04-07; nothing is said before then.`);
  assert.deepEqual([line("running").state, line("passed").state, line("did not pass").state, line("too few to tell").state, line(null).state], ["none yet", "holding", "below", "too few", "unread"]);
  // Nothing about the weather forward record (the official forecasts) moves it.
  const view = (n: number) => holdsUpView({ ledger: { [w.registerId]: { verdict: "passed", said: null }, [id]: { verdict: "running", said: null } }, board: [], kinds: [{ kind: "weather-fwd", scored: n, closed: n, waiting: 0, lastGraded: null, stateWords: "grading" }], fdr: { m: 1, judged: 1, passes: 1, expectedByChance: 0, bhSurvivors: [], perEntry: [] }, crowd: null, retired: [], survivorCheck: null }, [w]);
  assert.deepEqual(view(0), view(900));
  assert.equal(view(0).price.length, 1);
});

test("the Track record row waits for that day too, and the official forecasts' rows are not counted as its own", () => {
  const live = (n: number) => ({ ranges: [], chances: [], btc: null, vol: [], scored: { "weather-fwd": n, crowd: n } });
  const row = (n: number) => buildBoard(live(n), {}).find((b) => b.id === "weather-corrected")!;
  assert.deepEqual(row(900), row(0));
  assert.equal(row(900).status, "too few to tell");
  assert.equal(skillText(row(900)), "not read yet (judged once on 2027-04-07)");
  assert.equal(row(0).judged, looksOf(byId.get(row(0).forward!) as never)[0].date);
});
