// node --experimental-strip-types --test src/lib/fresh1-chips.test.ts
// fresh1 (owner 2026-12-21: "We must ensure no staleness"): every tab's main figure carries an age chip whose colour
// comes from its source's cadence. Read from the source text, not a browser: for each tab the per-tab freshness map
// judges (tab-freshness.ts TAB_SOURCES), MAIN names the component that draws the tab's main figure, and the test fails
// when that component (or a component it draws from the same file) shows no chip. A chip is one of:
//   <ReadAt at every>, <SessionAsOf day>, <FreshChip>, <Freshness>, <QuoteAge>, <NowCell>, <LiveBadge>,
//   <LiveQuote> (not staleAge={false}), <FeedPanel> (its ReadAt carries the feed's own cadence),
//   a <Section>, <KpiRow>, <PageHeader>, <PanelHeader> or <DeskCard> given at= (or readAt=),
//   an <AnswerLine> given day= or an as-of naming "the YYYY-MM-DD close" (its SessionAsOf, answer-line.tsx).
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { TAB_SOURCES } from "./tab-freshness.ts";

const C = new URL("../components/", import.meta.url);
const read = (file: string) => readFileSync(new URL(file, C), "utf8");

/** The component that draws each mapped tab's main figure: [file under src/components, function name]. */
export const MAIN: Readonly<Record<string, readonly [string, string]>> = {
  today: ["desk.tsx", "Today"],
  buy: ["best-bets.tsx", "BestBets"],
  board: ["board.tsx", "BoardTab"],
  windows: ["buying-windows.tsx", "BuyingWindowsTab"],
  equity: ["desk.tsx", "@assets"],
  crypto: ["desk.tsx", "@assets"],
  futures: ["desk.tsx", "@assets"],
  fx: ["desk.tsx", "@assets"],
  commodities: ["commodities.tsx", "Commodities"],
  strategic: ["strategic.tsx", "StrategicMaterials"],
  live: ["live-monitor.tsx", "LiveMonitorPage"],
  markets: ["desk.tsx", "@assets"],
  screener: ["screener-best.tsx", "BestBuys"],
  cheap: ["under10-today.tsx", "Under10Today"],
  exploder: ["explosive-today.tsx", "ExplosiveToday"],
  catalysts: ["catalysts-tab.tsx", "CatalystsTab"],
  spikes: ["spikes.tsx", "SpikesPanel"],
  swing: ["swing2-panel.tsx", "Swing2Top"],
  dividends: ["dividends-tab.tsx", "DividendsTab"],
  setups: ["desk.tsx", "Setups"],
  options: ["options-unusual.tsx", "UnusualOptions"],
  events: ["news-stream.tsx", "NewsStream"],
  macro: ["macro-markets.tsx", "TreasuryCurve"],
  econ: ["desk.tsx", "Economy"],
  bets: ["bet-value.tsx", "BetValuePage"],
  kalshi: ["bet-value.tsx", "BetValuePage"],
  polymarket: ["bet-value.tsx", "BetValuePage"],
  weather: ["desk.tsx", "WeatherPage"],
  politics: ["desk.tsx", "PoliticsPage"],
  nfl: ["nfl-desk.tsx", "NflDesk"],
  props: ["props-week.tsx", "PropsWeek"],
  sports: ["sports-slate.tsx", "SportsSlate"],
  holdings: ["holdings.tsx", "HoldingsPage"],
  desk: ["my-desk.tsx", "MyDesk"],
  report: ["health-dot.tsx", "HealthPanel"],
};

/**
 * Tabs whose main figure has no chip yet, each with the reason it could not be added in this round. The test fails
 * when a tab is missing from MAIN and here, and when a tab listed here has gained a chip (so the list only shrinks).
 */
export const KNOWN_GAPS: Readonly<Record<string, string>> = {};

/** The text of a top-level function (or const component) in a file, up to the next top-level one. */
function body(src: string, name: string): string | null {
  const m = new RegExp(`^(export )?(default )?(async )?function ${name}\\b|^(export )?const ${name}\\b`, "m").exec(src);
  if (!m) return null;
  const rest = src.slice(m.index);
  const n = /\n(export )?(default )?(async )?function \w+|\n(export )?const [A-Z]\w* = /.exec(rest.slice(5));
  return rest.slice(0, n ? n.index + 5 : undefined);
}

/** Each JSX opening tag of `name` in `text`, whole: braces and strings are skipped, so props holding JSX stay inside. */
export function tagsOf(text: string, name: string): string[] {
  const out: string[] = [];
  const re = new RegExp(`<${name}\\b`, "g");
  for (let m = re.exec(text); m; m = re.exec(text)) {
    let depth = 0;
    let quote: string | null = null;
    let i = m.index + name.length + 1;
    for (; i < text.length; i++) {
      const ch = text[i];
      if (quote) {
        if (ch === quote && text[i - 1] !== "\\") quote = null;
      } else if (ch === '"' || ch === "'" || ch === "`") quote = depth > 0 || ch === '"' ? ch : null;
      else if (ch === "{") depth++;
      else if (ch === "}") depth--;
      else if (ch === ">" && depth === 0) break;
    }
    out.push(text.slice(m.index, i + 1));
  }
  return out;
}

const PLAIN_CHIPS = ["ReadAt", "SessionAsOf", "FreshChip", "Freshness", "QuoteAge", "NowCell", "LiveBadge", "FeedPanel"];
const AT_WRAPPERS = ["Section", "KpiRow", "PageHeader", "PanelHeader", "DeskCard"];

/** Whether a piece of JSX source shows an age chip, by the rules at the top of this file. */
export function showsChip(text: string): boolean {
  if (PLAIN_CHIPS.some((c) => new RegExp(`<${c}\\b`).test(text))) return true;
  if (tagsOf(text, "LiveQuote").some((t) => !/staleAge=\{false\}/.test(t))) return true;
  if (AT_WRAPPERS.some((w) => tagsOf(text, w).some((t) => /\s(at|readAt)=\{/.test(t)))) return true;
  return tagsOf(text, "AnswerLine").some((t) => /\sday=\{/.test(t) || /\sasOf=\{[^]*?\d{4}-\d{2}-\d{2}|\sasOf=\{[^]*?\$\{[^}]*\} close/.test(t));
}

/** The main component's text and the texts of the same-file components it draws (one level). */
function mainTexts(file: string, fn: string): string[] {
  const src = read(file);
  if (fn === "@assets") {
    // The price tabs' figures: the desk's KpiRow and price book under `tab === "equity" || ...` (desk.tsx).
    const at = src.indexOf('{tab === "equity" || tab === "futures" || tab === "crypto" || tab === "fx" ? (');
    assert.ok(at > 0, "the price tabs' branch is in desk.tsx");
    return [src.slice(at, src.indexOf(") : tab === ", at))];
  }
  const b = body(src, fn);
  assert.ok(b, `${file} defines ${fn}`);
  const kids = [...new Set([...b.matchAll(/<([A-Z]\w*)/g)].map((m) => m[1]))].map((k) => body(src, k)).filter((x): x is string => !!x && x !== b);
  return [b, ...kids];
}

test("every tab the freshness map judges names the component of its main figure", () => {
  for (const tab of Object.keys(TAB_SOURCES)) assert.ok(MAIN[tab], `${tab}: add it to MAIN (the component drawing the tab's main figure)`);
});

test("every tab's main figure carries an age chip coloured by its source's cadence", () => {
  const missing: string[] = [];
  for (const [tab, [file, fn]] of Object.entries(MAIN)) {
    const has = mainTexts(file, fn).some(showsChip);
    if (KNOWN_GAPS[tab]) assert.equal(has, false, `${tab} now shows a chip: take it off KNOWN_GAPS`);
    else if (!has) missing.push(`${tab} (${file} ${fn})`);
  }
  assert.deepEqual(missing, [], `main figures with no age chip: ${missing.join(", ")}`);
});

test("the chip reader: a wrapper counts only with its time, a live price only with its age, an answer line only with its session", () => {
  assert.equal(showsChip(`<PageHeader title="x" what={<>a {b}</>} at={v ? v.at : null} every="10 min" />`), true);
  assert.equal(showsChip(`<PageHeader title="x" what={<>a</>} />`), false);
  assert.equal(showsChip(`<LiveQuote id={r.s} kind="equity" staleAge={false} />`), false);
  assert.equal(showsChip(`<LiveQuote id={r.s} kind="equity" />`), true);
  assert.equal(showsChip("<AnswerLine trust=\"passed\" asOf={d ? `the ${d} close` : null} />"), true);
  assert.equal(showsChip(`<AnswerLine trust="passed" asOf={stamp(at)} />`), false);
  assert.equal(showsChip(`<AnswerLine trust="passed" asOf={x} day={store.day} />`), true);
  assert.equal(showsChip(`<ReadAt at={t} every="5 min" />`), true);
});
