// tabs34, round 3 of the tab track (owner 2026-12-23: "do that at least 5 times and make sure you get meaningful
// upgrades each time"). Pure functions where there is one; source checks for page changes that have none. The local
// walk (research/tabs34/audit.md) shows each one drawn.
import "../../../scripts/no-real-fetch.mjs"; // audit16: no request leaves the machine (scripts/fetch-guard.test.mjs)
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { readFailedText } from "./read-failed.ts";
import { seedCoinsFromBoard } from "./coin-seed.ts";
import { LaneClient } from "../fast-lane.ts";
import { datedHeading, usableHeading } from "../../components/ui/tab-finder-logic.ts";
import { SITE_MAP, SITE_SECTIONS } from "../site-map.ts";
import type { PriceState } from "../live-hub.ts";
import { scorecardLead } from "../models8/track-record.ts";

const comp = (f: string) => readFileSync(new URL(`../../components/${f}`, import.meta.url), "utf8");

test("the failed-read line says the read failed and how to ask again, never 'not built yet'", () => {
  assert.equal(readFailedText("Today's 10"), "Today's 10 could not be read just now; reloading the page asks again.");
  assert.equal(readFailedText("the board. "), "The board could not be read just now; reloading the page asks again.");
  assert.doesNotMatch(readFailedText("x"), /not built|yet/);
});

test("lists whose failed read showed as an empty state use the shared line; the server's words go to the hover title", () => {
  const states = comp("ui/states.tsx");
  assert.match(states, /export function ReadFailed\(/);
  assert.match(states, /title=\{detail \?\? undefined\}/);
  for (const [f, re] of [
    ["under10-today.tsx", /if \(!view && load\?\.unavailable\) return <ReadFailed what="Today's 10"/],
    ["explosive-today.tsx", /if \(!view && load\?\.unavailable\) return <ReadFailed what="Today's list"/],
    ["explosive4.tsx", /if \(!load\?\.view && load\?\.unavailable\) return <ReadFailed what="The big-move list"/],
    ["explosive-board.tsx", /problem \? <ReadFailed what="The board"/],
    ["explosive-v2.tsx", /load\?\.unavailable \? readFailedText\("This week's list"\)/],
    ["explosive-closes-fold.tsx", /<ReadFailed what="The closes-only list"/],
    ["swing-tab.tsx", /<ReadFailed what="The track record"/],
    ["under10-setup.tsx", /<ReadFailed what="The setup parts"/],
    // Lists that printed the server's raw error in their text.
    ["sentiment-board.tsx", /<ReadFailed what="What people are saying" detail=\{state\.unavailable\} \/>/],
    ["saying-block.tsx", /<ReadFailed what="What people are saying" detail=\{state\.unavailable\} \/>/],
    ["screener-opps.tsx", /<ReadFailed what="The list" detail=\{view\.unavailable\}/],
    ["screener-scans.tsx", /<ReadFailed what="The scans" detail=\{view\.unavailable\}/],
    ["screener-every.tsx", /<ReadFailed what="The list" detail=\{view\.unavailable\}/],
    ["analyst-insider-body.tsx", /<ReadFailed what="Analysts and insiders" detail=\{load\.unavailable\}/],
    ["cheap-stocks.tsx", /<ReadFailed what="The lists" detail=\{load\.unavailable\}/],
    ["screen-history-body.tsx", /<ReadFailed what="The stored days" detail=\{history\.unavailable\}/],
  ] as const) assert.match(comp(f), re, f);
  // The "not built yet" empty states no longer carry the failure as their reason.
  for (const f of ["under10-today.tsx", "explosive-today.tsx", "explosive4.tsx"]) assert.doesNotMatch(comp(f), /reason=\{load\?\.unavailable \?\?/, f);
  assert.doesNotMatch(comp("explosive-board.tsx"), /No board has been built yet\{problem/);
});

test("a coin's first price comes from the board: price and trade time only, never over a price already held", () => {
  const states = new Map<string, PriceState>();
  const held: PriceState = { price: 3000, asOf: 5, base: 2900, session: null, source: "stream", receivedAt: 5 };
  states.set("ETH-USD", held);
  const rows = [
    { id: "BTC-USD", price: 91234.5, change: -0.012, asOf: 1_000 },
    { id: "ETH-USD", price: 3100.2, asOf: 1_000 },
    { id: "SOL-USD", price: 0, asOf: 1_000 },
    { id: "SPY", price: 612.4, asOf: 1_000 },
    { id: "DOGE-USD", price: 0.3, asOf: 9_999_999 },
    null,
  ];
  assert.equal(seedCoinsFromBoard(rows, ["BTC-USD", "ETH-USD", "SOL-USD", "DOGE-USD"], states, 2_000), true);
  assert.deepEqual(states.get("BTC-USD"), { price: 91234.5, asOf: 1_000, base: null, session: null, source: "poll", receivedAt: 2_000 });
  assert.equal(states.get("ETH-USD"), held, "a held price is left alone");
  assert.equal(states.has("SOL-USD"), false, "no price, no seed");
  assert.equal(states.has("SPY"), false, "only the coins asked for");
  assert.equal(states.get("DOGE-USD")?.asOf, null, "a trade time after now is not believed");
  assert.equal(seedCoinsFromBoard(rows, ["BTC-USD"], states, 3_000), false);
});

test("the lane keeps its last whole board and tells listeners; a one-kind board is not kept", async () => {
  const rows = [{ id: "BTC-USD", price: 1 }];
  const lane = new LaneClient(async (url) => new Response(JSON.stringify(url.includes("board=all") ? rows : [{ id: "SPY", price: 2 }]), { status: 200 }));
  const heard: unknown[][] = [];
  const last = () => lane.lastBoard;
  const off = lane.onBoard((r) => heard.push([...r]));
  assert.equal(last(), null);
  await lane.board("equity");
  assert.equal(last(), null);
  await lane.board(null);
  assert.deepEqual(last()?.rows, rows);
  assert.deepEqual(heard, [rows]);
  off();
  await lane.board(null);
  assert.equal(heard.length, 1);
  // useLivePrices seeds from it at once and on every later board.
  const hook = readFileSync(new URL("../use-live-prices.ts", import.meta.url), "utf8");
  assert.match(hook, /if \(lane\.lastBoard\) seed\(lane\.lastBoard\.rows\);\n\s+return lane\.onBoard\(seed\);/);
  assert.match(hook, /s\.base == null;/);
});

test("the site map offers no NFL matchup or weather station as a section", () => {
  for (const t of ["MIN at NE", "NO at CARdivision game", "Chicago Midway, daily high", "New York Central Park, daily low"]) assert.equal(datedHeading(t), true, t);
  for (const t of ["Weather (daily highs)", "Stocks at a glance", "Buying at the open or at the close"]) assert.equal(datedHeading(t), false, t);
  const offered = Object.values(SITE_SECTIONS).flat();
  assert.deepEqual(offered.filter(datedHeading), []);
  // The stored map still lists them (a later run of scripts/site-map.mjs leaves them out); only the offer changes.
  assert.ok(Object.values(SITE_MAP).flat().some((s) => datedHeading(s.text)));
  assert.equal(usableHeading("Stocks at a glance"), true);
  assert.match(readFileSync(new URL("../../../scripts/site-map.mjs", import.meta.url), "utf8"), /usableHeading\(h\.text\) && !datedHeading\(h\.text\)/);
});

test("thirteen parts drawn on one tab each are doors that fetch their body when drawn", () => {
  const desk = comp("desk.tsx");
  for (const [m, n] of [["sentiment-gauges", "SentimentGauges"], ["hazards", "Hazards"], ["crypto-mood", "CryptoMood"], ["listed-directory", "ListedDirectory"], ["entry-spread", "EntrySpread"], ["analyst-insider", "AnalystInsider"], ["halts", "Halts"], ["revenue-lag", "RevenueLag"], ["rates-extra", "RatesExtra"], ["holdings-extra", "HoldingsExtra"], ["insider-filings", "InsiderFilings"], ["company-fundamentals", "CompanyFundamentals"], ["screen-history", "ScreenHistory"]] as const) {
    const door = comp(`${m}.tsx`);
    assert.match(door, new RegExp(`lazy\\(\\(\\) => import\\("@/components/${m}-body"\\)`), m);
    assert.match(door, new RegExp(`export function ${n}\\((props: ComponentProps<typeof Body\\.${n}>)?\\)`), m);
    assert.doesNotMatch(door, new RegExp(`^import \\{[^}]*\\} from "@/components/${m}-body"`, "m"), `${m}: only a type import of the body`);
    assert.match(comp(`${m}-body.tsx`), new RegExp(`export function ${n}\\(`), m);
    assert.match(desk, new RegExp(`import \\{[^}]*\\b${n}\\b[^}]*\\} from "@/components/${m}"`), `${m}: the desk's import is unchanged`);
  }
});

test("a sentiment list where no name has an expert reading leaves the Experts column out and says so", () => {
  const s = comp("sentiment-board.tsx");
  assert.match(s, /const anyExpert = rows\.some\(\(r\) => r\.expert != null \|\| r\.parts === 1\);/);
  assert.match(s, /const anyChange = anyExpert && /);
  assert.match(s, /\{anyExpert && <th [^>]*>Experts<\/th>\}/);
  assert.match(s, /\{anyExpert && <td /);
  assert.match(s, /No name on this list has an expert reading stored, so the Experts column is left out\./);
});

test("the predictions scorecard leads with its answer, counted from the rows' own standings", () => {
  const row = (n: number, t: number | null) => ({ n, days: 20, brier: { model: 0.2, baseline: 0.2 }, tVsBaseline: t, baseline: "the price" });
  assert.equal(scorecardLead([row(500, -3), row(500, 3), row(500, 2.5), row(500, 0.4), row(10, null)]), "Of the 5 chances the site shows: 1 beat the figure they have to beat, 2 did worse than it, 1 show no clear difference, 1 have too few graded rows to tell.");
  assert.equal(scorecardLead([]), "No chance shown on the site has graded rows yet.");
  const card = comp("models8-scorecard.tsx");
  assert.match(card, /<p className="text-sm" data-m8-lead="">\{scorecardLead\(rows\)\}<\/p>/);
  assert.ok(card.indexOf("Against the figure it has to beat") < card.indexOf(">Graded<"), "the verdict column comes before the counts");
});

test("Site status on a phone: five stores that need a look first; late checks alone, on-time ones folded", () => {
  const s = comp("data-status.tsx");
  assert.match(s, /<PhoneList first=\{5\} total=\{needs\.length\} noun="stores that need a look"/);
  assert.match(s, /\{lateMen\.map\(\(c\) => \(/);
  assert.match(s, /<Fold summary="On time" hint=\{`\$\{view\.deadMen\.length - lateMen\.length\} checks`\}/);
  assert.doesNotMatch(s, /view\.deadMen\.map\(/);
});
