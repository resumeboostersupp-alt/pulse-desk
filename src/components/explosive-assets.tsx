import { useEffect, useMemo, useState } from "react";
import { passWord } from "@/lib/sig1/correction";
import { useServerFn } from "@tanstack/react-start";
import type { Quote } from "@/lib/market.functions";
import { loadFuturesExtraView, loadFxExtraView, type FuturesExtra, type FxExtra } from "@/lib/tab-extras.functions";
import { withBoardBasis } from "@/lib/tab-extras";
import { loadExchangeBoard, type ExchangeBoard } from "@/lib/exchange-board.functions";
import { loadCoinDriverStripView } from "@/lib/crypto-drivers.functions";
import { loadBreakoutRadarBoard, type RadarLoad } from "@/lib/breakout.functions";
import { shareRead } from "@/lib/share-read";
import { breakoutResults } from "@/lib/breakout-results";
import { useBoardItems } from "@/components/market-extra";
import { Fold } from "@/components/ui/fold";
import { CLASS_ONE, CLASS_WORDS, assetSentence, directionOf, futuresClass, fromCoins, fromExtra, hasTestedSignal, isUnusual, leadOrder, notReadWhy, readingsAgree, reasonCounts, sortAssets, sortByTally, withHistories, withReadings, type AssetClass, type AssetRow, type StripLike } from "@/lib/explosive-assets";
import { loadExplosiveCoinHistories, type CoinHist } from "@/lib/explosive-coin-history.functions";
import { loadSentimentDashboardView, type SentimentDashboard } from "@/lib/sentiment-gauges.functions";
import { DIR_CLASSES, DIR_RULE, applies, failedTestsLine, LOGIT_ID, READING_IDS, READING_WORDS, VOTE_ID, in100, passedLogit, rowLead, shownCell, tallyWords, type RId, type RowLead, type Tally, type Vote, type Votes } from "@/lib/explosive-direction";
import { explosiveDirectionResults } from "@/lib/explosive-direction-results";
import { explosiveDirectionTrend } from "@/lib/explosive-direction-trend-results";
import { INVENTORY, INVENTORY_CHECKED } from "@/lib/explosive-direction-inventory";
import { A_WORDS, type AId, type AssetGroup } from "@/lib/explosive-v3";
import { AnswerLine } from "@/components/ui/answer-line";
import { WideTable } from "@/components/ui/wide-table";
import { explosiveV3Results } from "@/lib/explosive-v3-results";
import { TRUST_WORDS, assetRowAnswer, coinAnswer, futuresAnswer, readingTrust, type Answer } from "@/lib/explosive-v3-plain";
import { fmtSignedPct } from "@/components/ui/format";

// The Explosive tab's coins, commodities, currencies, stock-index and rate futures (owner 2026-12-07: "I can't see
// assets or crypto. Fix this and upgrade it"; and "is the price going to go down or up", plainly, first). Reads only
// loaders the Futures, Currencies and Crypto tabs already run, plus the breakout radar's after-close store (its
// trend template and explosive round 3's readings for each coin and future, register 2026-12-07-explosive-assets-history).
// Display only: nothing here is graded, ranked for a record or a forecast beyond what its test passed.

const num = (x: unknown): x is number => typeof x === "number" && Number.isFinite(x);
const signed = (x: number | null | undefined, d = 1) => fmtSignedPct(x, d, "–");
const tone = (x: number | null | undefined) => (!num(x) ? "text-muted" : x > 0 ? "text-up" : x < 0 ? "text-down" : "");
const money = (x: number | null) => (!num(x) ? "–" : x >= 1000 ? x.toLocaleString("en-US", { maximumFractionDigits: 0 }) : x >= 1 ? x.toFixed(2) : x.toPrecision(3));
const CLASSES: AssetClass[] = ["coin", "commodity", "currency", "index", "rates"];
const SHOW = 12;
const DIR = explosiveDirectionResults;
const clock = (iso: string | null | undefined) => (iso ? `${new Date(iso).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZone: "UTC" })} UTC` : null);
const MARK: Record<string, string> = { "1": "▲", "-1": "▼", "0": "–" };
const classDays = (c: AssetClass, h: number) => `${h} ${c === "coin" ? "days" : "sessions"}`;

/** The direction answer for the whole list, from the two registered tests' held-out figures. */
function directionAnswer(): { sentence: string; trust: "passed" | "no edge"; detail: string } {
  const passed = [...DIR.vote.judge, ...DIR.logit.judge].filter((c) => c.verdict === "PASSED");
  const failedClasses = DIR_CLASSES.filter((c) => !passed.some((p) => p.cls === c)).map((c) => CLASS_WORDS[c].toLowerCase());
  const v5 = DIR.vote.judge.filter((c) => c.h === 5 && c.model.hit != null).map((c) => Math.round((c.model.hit ?? 0) * 100));
  const range = v5.length ? `${Math.min(...v5)} to ${Math.max(...v5)} in 100` : "–";
  const lead = passed.length
    ? `${passed.map((c) => `${CLASS_WORDS[c.cls]}: after an unusual move, a model of the readings passed its test at ${classDays(c.cls, c.h)} (right ${in100(c.model.hit)} on held-out months${c.alwaysUp?.hit != null ? `; 'always up' was right ${in100(c.alwaysUp.hit)}` : ""}).`).join(" ")} ${failedClasses.length ? `For ${failedClasses.join(", ")}, nothing passed: the readings could not tell up from down.` : ""}`
    : "After an unusual move, the readings could not tell up from down for any kind of asset.";
  const detail = `Two registered tests, scored once on held-out months (${DIR.vote.judge[0] ? "2024-07 to 2026-11" : "–"}): a simple vote of six readings (right ${range} over 5 days, no better than the move's own direction after costs) and a walk-forward model of the same readings. 30 class-and-horizon cells were tried; ${passed.length} passed.${passed.some((c) => c.cls === "commodity") ? " The commodity pass is weak: on the earlier years the same model was right only " + in100(DIR.logit.development.find((d) => d.cls === "commodity" && d.h === passed[0].h)?.model.hit) + ", and it calls Up most of the time, in years when commodities rose. It is being written down forward (2026-12-07-explosive-direction-commodity-forward)." : ""}`;
  return { sentence: lead.trim(), trust: passed.length ? "passed" : "no edge", detail };
}

/** Each reading's status words for a class: in the model that passed, or part of a test that failed. */
function readingStatus(cls: AssetClass): string {
  const lg = passedLogit(DIR.logit, cls);
  if (lg) return `used by the model that passed at ${classDays(cls, lg.cell.h)} (${LOGIT_ID}); on its own untested`;
  const cell = shownCell(DIR.vote.judge, cls);
  return cell ? `part of a vote that failed its test (right ${in100(cell.model.hit)} over ${classDays(cls, cell.h)}, ${VOTE_ID}); on its own untested` : "untested";
}

type ChipInfo = { id: RId; vote: Vote | null; asOf: string | null; why: string | null };

function Chip({ c, status }: { c: ChipInfo; status: string }) {
  const w = READING_WORDS[c.id];
  const mark = c.vote == null ? "–" : MARK[String(c.vote)];
  const look = c.vote == null ? "border-dashed text-muted" : c.vote > 0 ? "text-up" : c.vote < 0 ? "text-down" : "text-muted";
  const title = c.vote == null ? `${w.name}: not read (${c.why ?? "no reading"}).` : `${w.name}: ${c.vote > 0 ? "points up" : c.vote < 0 ? "points down" : "no lean"}. ${w.line}. Source: ${w.source}, as of ${c.asOf ?? "–"}. Status: ${status}.`;
  return (
    <span title={title} className={`inline-flex items-center gap-1 whitespace-nowrap rounded border border-border px-1.5 text-xs ${look}`}>
      <span aria-hidden="true">{mark}</span>
      <span className="text-fg">{w.name}</span>
      <span className="sr-only">{title}</span>
    </span>
  );
}

function useOnce<T>(key: string, ask: () => Promise<T | null>): T | null | undefined {
  const [v, setV] = useState<T | null | undefined>(undefined);
  useEffect(() => {
    if (!key) return;
    let alive = true;
    ask().then((x) => alive && setV(x ?? null)).catch(() => alive && setV(null));
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return v;
}

/** The row's class in the round-3 test's words (coins vs the four futures classes). */
const groupOf = (r: AssetRow): AssetGroup => (r.cls === "coin" ? "coin" : r.cls);

/** A coin direction test (rises against falls) that passed is the only thing here that may show "Up". */
const COIN_DIRECTION_PASSED = explosiveV3Results.assets.tests.some((x) => x.group === "coins" && x.side === "DIRECTION" && x.verdict === "PASSED");

/** The tab's plain answer in the shared answer line; the sentence and detail are the tab's own words. */
function AnswerBox({ title, a, lean = "none", asOf }: { title: string; a: Answer; lean?: "up" | "none"; asOf: string | null }) {
  return (
    <AnswerLine
      label={title}
      lean={lean}
      trust={a.trust}
      sentence={a.lead}
      extra={a.detail || undefined}
      source="registered held-out test, daily charts"
      asOf={asOf}
    />
  );
}

/** The readings that are on for a row, each with its test word; shown on hover and in the row's fold. */
function readingsLine(r: AssetRow): string {
  const f = r.x3?.flags;
  if (!f) return "Not read yet: the readings are taken after each close.";
  const on = (Object.keys(f) as AId[]).filter((k) => f[k] === true);
  if (!on.length) return "None of the tested readings is on at the last close.";
  return on.map((k) => `${A_WORDS[k].name} (${TRUST_WORDS[readingTrust(k, groupOf(r))]})`).join("; ");
}

export function ExplosiveAssets({ board, onOpenCoin, onOpenBoard }: { board: Quote[] | null | undefined; onOpenCoin: (m: { id: string; name: string; kind: "crypto" }) => void; onOpenBoard: (id: string) => void }) {
  const askFut = useServerFn(loadFuturesExtraView);
  const askFx = useServerFn(loadFxExtraView);
  const askCoins = useServerFn(loadExchangeBoard);
  const askStrip = useServerFn(loadCoinDriverStripView);
  const askRadar = useServerFn(loadBreakoutRadarBoard);
  const fut = useBoardItems(board, "futures");
  const fx = useBoardItems(board, "fx");
  const futData = useOnce<FuturesExtra>(fut.key, () => askFut({ data: { items: fut.items.slice(0, 80) } }));
  const fxData = useOnce<FxExtra>(fx.key, () => askFx({ data: { items: fx.items.slice(0, 80) } }));
  const coins = useOnce<ExchangeBoard>("coins", () => askCoins());
  const strip = useOnce<{ day: string | null; at: string | null; coins: Record<string, unknown> }>("strip", () => askStrip());
  // Shared with the radar card on the same tab (one read of the 534 KB stored view, not two).
  const radar = useOnce<RadarLoad>("radar", () => shareRead("breakout-radar", () => askRadar()));
  const askSent = useServerFn(loadSentimentDashboardView);
  const sent = useOnce<SentimentDashboard>("sentiment", () => askSent());
  const vix = sent?.gauges?.find((g) => g.id === "vix") ?? null;

  const tested = useMemo(() => {
    const rows = radar?.view?.radar?.rows ?? [];
    const m = new Map<string, boolean>();
    for (const r of rows) if (r.kind === "futures") m.set(String(r.id).toUpperCase(), r.flags?.trendTemplate === true);
    return m;
  }, [radar]);
  const radarDay = radar?.view?.radar?.day ?? null;
  const live = radar?.view?.assets ?? null;

  const base = useMemo(() => {
    const out: AssetRow[] = [];
    if (coins?.rows) out.push(...fromCoins(coins.rows, (strip?.coins as StripLike | undefined) ?? null));
    // Crypto futures are left out: the coins themselves are listed from the exchanges.
    if (futData?.rows) out.push(...fromExtra(withBoardBasis(futData.rows, board), (r) => futuresClass(r.group, r.feed), tested).filter((r) => r.cls !== "coin"));
    if (fxData?.rows) out.push(...fromExtra(withBoardBasis(fxData.rows, board), "currency", null));
    return withReadings(out, live?.rows);
  }, [coins, strip, futData, fxData, tested, live, board]);
  // Coins the collector does not read get their own Coinbase daily history (the Crypto tab's 6-hour feed): the ones
  // unusual by Coinbase's 30-day figure, most unusual first, at most 40.
  const askHist = useServerFn(loadExplosiveCoinHistories);
  const wantHist = useMemo(() => base.filter((r) => r.cls === "coin" && !r.x3 && r.open.kind === "crypto" && (r.unusual ?? 0) >= 2).sort((a, b) => (b.unusual ?? 0) - (a.unusual ?? 0)).slice(0, 40).map((r) => r.symbol), [base]);
  const coinHists = useOnce<CoinHist[]>(wantHist.length ? [...wantHist].sort().join(",") : "", () => askHist({ data: { coins: wantHist } }));
  const rows = useMemo(() => sortAssets(withHistories(base, coinHists ?? null)), [base, coinHists]);
  const tooNewCoins = rows.filter((r) => r.volumeDays != null).length;

  const [cls, setCls] = useState<AssetClass | "all">("all");
  const [onlyUnusual, setOnlyUnusual] = useState(true);
  const [onlyAgree, setOnlyAgree] = useState(false);
  const [byTally, setByTally] = useState(false);
  const [all, setAll] = useState(false);
  const passed = (id: string, r: AssetRow) => readingTrust(id as AId, groupOf(r)) === "passed";
  // Each row's readings, votes, tally and lead (2026-12-07-explosive-direction-*).
  const dir = useMemo(() => {
    const m = new Map<string, ReturnType<typeof directionOf> & { lead: RowLead }>();
    for (const r of rows) {
      const d = directionOf(r, vix?.pct ?? null);
      m.set(r.key, { ...d, lead: rowLead(r.cls, d.tally, d.isEvent, DIR.vote, DIR.logit, d.x, d.scope) });
    }
    return m;
  }, [rows, vix]);
  const tallyOf = (r: AssetRow): Tally => dir.get(r.key)?.tally ?? { up: 0, down: 0, flat: 0, notRead: READING_IDS.length, call: 0, margin: 0 };
  const inClass = cls === "all" ? rows : rows.filter((r) => r.cls === cls);
  // Default view: unusual today, or carrying a reading that passed its test.
  const unusualOnly = onlyUnusual ? inClass.filter((r) => isUnusual(r) || hasTestedSignal(r, passed)) : inClass;
  const filtered = onlyAgree ? unusualOnly.filter((r) => readingsAgree(tallyOf(r))) : unusualOnly;
  // Rows with a tested lean first; then unusual rows without one; then the rest (owner 2026-12-07: "too many can't tells").
  const ordered = useMemo(
    () => (byTally ? sortByTally(filtered, tallyOf) : leadOrder(filtered, (r) => dir.get(r.key)?.lead)),
    [filtered, byTally, dir], // eslint-disable-line react-hooks/exhaustive-deps
  );
  const leaning = ordered.filter((r) => dir.get(r.key)?.lead.trust === "passed");
  const noLean = ordered.filter((r) => dir.get(r.key)?.lead.trust !== "passed");
  const reasons = reasonCounts(noLean.map((r) => dir.get(r.key)?.lead));
  const anyPassedLead = leaning.length > 0;
  const failedLine = failedTestsLine(DIR.vote, DIR.logit, explosiveDirectionTrend);
  const dirA = directionAnswer();
  // The answer lines' as-of: when the readings were read (the collector's store), else when the test was scored.
  const readAt = live?.at ? `${clock(live.at)} (after the ${live.day} close)` : null;
  const scored = `test scored ${clock(explosiveV3Results.generatedAt)}; per-asset readings not written yet${radarDay ? ` (radar last written after the ${radarDay} close)` : ""}`;
  const shown = leaning;
  const shownRest = all ? noLean : noLean.slice(0, SHOW);
  const counts = useMemo(() => Object.fromEntries(CLASSES.map((c) => [c, rows.filter((r) => r.cls === c).length])) as Record<AssetClass, number>, [rows]);
  const loading = coins === undefined || (fut.key !== "" && futData === undefined);
  const failed = [coins === null ? "coins (exchange board)" : null, futData === null ? "futures" : null, fxData === null ? "currencies" : null].filter(Boolean);
  const coinA = coinAnswer();
  const futA = futuresAnswer();
  // Hide a column no shown row has.
  const hasWeek = [...shown, ...shownRest].some((r) => num(r.w1));
  const hasMonth = [...shown, ...shownRest].some((r) => num(r.m1));

  const open = (r: AssetRow) => (r.open.kind === "crypto" ? onOpenCoin({ id: r.open.id, name: r.name, kind: "crypto" }) : onOpenBoard(r.open.id));
  /** The row's six readings as chips, each with its as-of; a reading that does not apply to the class is left out. */
  const chipsFor = (r: AssetRow, v: Votes): ChipInfo[] => {
    const collector = r.x3 ? `${clock(live?.at)} (${r.x3.barDay} bar)` : r.hist?.lastDay ? `the ${r.hist.lastDay} bar (${r.hist.source === "coinbase" ? "Coinbase daily candles" : "Yahoo daily closes"}, ${r.hist.bars} bars)` : null;
    const priceAt = r.cls === "coin" ? clock(coins?.at) : clock(r.cls === "currency" && !r.feed?.endsWith("=F") ? fxData?.pricesAt : futData?.pricesAt);
    const out: ChipInfo[] = [];
    for (const id of READING_IDS) {
      if (!applies(r.cls, id)) continue;
      const fromCollector = id === "trend3m" || id === "year12" || id === "volume";
      const asOf = fromCollector ? collector : id === "fear" ? (vix?.asOf ?? null) : id === "stretch" ? collector && priceAt : priceAt;
      const why = notReadWhy(r, id);
      out.push({ id, vote: v[id], asOf, why });
    }
    return out;
  };

  /** One table of rows: a tested lean shows its full test line, a "Can't tell" a short reason (the full line on hover). */
  const assetTable = (list: AssetRow[]) => (
    <WideTable className="overflow-x-auto px-2 sm:px-0">
      <table className="w-full min-w-[40rem] text-sm">
        <thead>
          <tr className="border-b border-border text-left text-muted">
            <th scope="col" className="px-3 py-2 font-medium" title="Up or Down only where a registered test passed, with its measured hit rate. 'Can't tell' means nothing tested says which way; the readings are shown anyway.">
              Up or down?{!anyPassedLead && <span className="block text-xs font-normal">none tested passed</span>}
            </th>
            <th scope="col" className="px-2 py-2 font-medium">Asset and what happened</th>
            <th scope="col" className="px-2 py-2 text-right font-medium" title="The last price on the site's board or the coin exchange list">Price</th>
            <th scope="col" className="px-2 py-2 text-right font-medium" title="Coins: last 24 hours on the busier venue. Futures: close to close. Currencies: the last full day.">Today</th>
            {hasWeek && <th scope="col" className="px-2 py-2 text-right font-medium" title="Change over the last 5 sessions">Past week</th>}
            {hasMonth && <th scope="col" className="px-2 py-2 text-right font-medium" title="Change over the last 21 sessions">Past month</th>}
          </tr>
        </thead>
        <tbody className="divide-y divide-border">
          {list.map((r) => {
            const a = assetRowAnswer(groupOf(r), r.x3?.flags ?? null, r.tested, !r.x3 && !!live?.rows?.length);
            const d = dir.get(r.key);
            const lead: RowLead = d?.lead ?? { word: "Can't tell", tone: "muted", trust: "untested", line: "", reason: "untested", short: "not tested yet" };
            const chips = d ? chipsFor(r, d.votes) : [];
            const status = readingStatus(r.cls);
            return (
              <tr key={r.key} className="align-top hover:bg-surface-2">
                <td className="px-3 py-1.5" title={lead.line}>
                  <span className={`font-medium ${lead.tone === "up" ? "text-up" : lead.tone === "down" ? "text-down" : "text-muted"}`}>
                    {lead.tone === "up" ? "▲ " : lead.tone === "down" ? "▼ " : ""}
                    {lead.word}
                  </span>
                  {lead.trust === "passed" && <span className="ml-1 whitespace-nowrap rounded border border-up/50 px-1 text-xs text-up" title={`${passWord(LOGIT_ID, true)}: see the line below`}>{passWord(LOGIT_ID, true)}</span>}
                  <span className="mt-0.5 block max-w-[22rem] text-xs text-muted">{lead.trust === "passed" ? lead.line : lead.short}</span>
                </td>
                <td className="px-2 py-1.5" data-card="wide">
                  <button type="button" className="min-h-11 text-left" onClick={() => open(r)} title="Open the chart">
                    <span className="font-mono font-semibold">{r.symbol}</span>{r.name !== r.symbol && <span className="text-muted"> {r.name.slice(0, 30)}</span>}
                    <span className="ml-1 rounded border border-border px-1 text-xs text-muted">{CLASS_ONE[r.cls]}</span>
                  </button>
                  <span className="block text-xs">{assetSentence(r)}</span>
                  {d && <span className="mt-0.5 block text-xs text-muted">Readings: {tallyWords(d.tally)}</span>}
                  {chips.length > 0 && (
                    <>
                      <span className="mt-1 hidden flex-wrap gap-1 sm:flex">{chips.map((c) => <Chip key={c.id} c={c} status={status} />)}</span>
                      <details className="mt-1 sm:hidden">
                        <summary className="min-h-9 cursor-pointer text-xs text-muted">Show the {chips.length} readings</summary>
                        <span className="mt-1 flex flex-wrap gap-1">{chips.map((c) => <Chip key={c.id} c={c} status={status} />)}</span>
                      </details>
                    </>
                  )}
                  <span className="mt-0.5 block text-xs text-muted" title={a.why}>
                    Also shown, not used for up or down: {a.trust === "passed" ? `${a.word.toLowerCase()} (size, passed a test)` : `round-3 signals ${r.x3 ? "read" : "not read yet"}`}
                    {r.lean ? `; driver strip ${r.lean === "mixed" ? "mixed" : `leans ${r.lean}`} (untested${strip?.at ? `, ${clock(strip.at)}` : ""})` : ""}. {readingsLine(r)}
                  </span>
                </td>
                <td className="px-2 py-1.5 text-right font-mono">{money(r.price)}</td>
                <td className={`px-2 py-1.5 text-right font-mono ${tone(r.d1)}`}>{signed(r.d1)}</td>
                {hasWeek && <td className={`px-2 py-1.5 text-right font-mono ${tone(r.w1)}`}>{signed(r.w1)}</td>}
                {hasMonth && <td className={`px-2 py-1.5 text-right font-mono ${tone(r.m1)}`}>{signed(r.m1, 0)}</td>}
              </tr>
            );
          })}
        </tbody>
      </table>
    </WideTable>
  );

  return (
    <section className="rounded-xl border border-border bg-surface">
      <div className="border-b border-border px-4 py-3">
        <p className="text-xs uppercase tracking-wide text-muted">Coins · commodities · currencies · index and rate futures</p>
        <h2 className="text-sm font-medium">Coins and other assets: going up or down?</h2>
        <div className="mt-2 grid gap-2 lg:grid-cols-2">
          <AnswerBox title="Coins: bigger moves" a={coinA} lean={COIN_DIRECTION_PASSED ? "up" : "none"} asOf={readAt ?? scored} />
          <AnswerBox title="Futures and currencies: bigger moves" a={futA} asOf={readAt ?? scored} />
          <AnswerLine
            className="lg:col-span-2"
            label="After an unusual move: up or down?"
            lean="none"
            trust={dirA.trust}
            sentence={dirA.sentence}
            extra={dirA.detail}
            source="registered held-out tests (2026-12-07-explosive-direction-vote-history, -logit-history), daily charts and VIX"
            asOf={`scored ${clock(DIR.generatedAt)}; readings ${readAt ?? "not written yet"}`}
          />
        </div>
        <p className="mt-1 text-xs text-muted">
          {live?.day ? `Readings from each coin's and future's daily chart after the ${live.day} close.` : "Readings are taken from each coin's and future's daily chart after each close; the first set is written after the next close."}
          {radarDay ? ` Trend template checked after the ${radarDay} close.` : ""} Register 2026-12-07-explosive-assets-history; held-out months {"2024-07"} to {"2026-11"}.
        </p>
        <div className="mt-2 flex flex-wrap items-center gap-1.5 text-xs" role="group" aria-label="Kind of asset">
          <button type="button" aria-pressed={cls === "all"} onClick={() => setCls("all")} className={`min-h-11 rounded-full border px-3 ${cls === "all" ? "border-primary text-primary" : "border-border text-muted"}`}>All ({rows.length})</button>
          {/* A kind with nothing on the board (interest-rate futures read (0) on 12-07) is hidden rather than offered empty. */}
          {CLASSES.filter((c) => (counts[c] ?? 0) > 0 || cls === c).map((c) => (
            <button key={c} type="button" aria-pressed={cls === c} onClick={() => setCls(c)} className={`min-h-11 rounded-full border px-3 ${cls === c ? "border-primary text-primary" : "border-border text-muted"}`}>
              {CLASS_WORDS[c]} ({counts[c] ?? 0})
            </button>
          ))}
        </div>
      </div>
      {loading && <p className="px-4 py-3 text-sm text-muted">Reading coins, futures and currencies…</p>}
      {failed.length > 0 && <p className="px-4 pt-3 text-xs text-muted">Did not load just now: {failed.join(", ")}. The rest is shown.</p>}
      {!loading && !ordered.length && (
        <p className="px-4 py-4 text-sm text-muted">
          {onlyUnusual ? `Nothing ${cls === "all" ? "here" : `in ${CLASS_WORDS[cls].toLowerCase()}`} is moving unusually or carrying a tested signal right now. ` : "Nothing to show. "}
          {onlyUnusual && inClass.length > 0 && <button type="button" className="underline" onClick={() => setOnlyUnusual(false)}>Show all {inClass.length}</button>}
        </p>
      )}
      {!loading && ordered.length > 0 && (
        <p className="px-4 pt-3 text-xs text-muted">
          Up or Down shows only where a registered test passed for that kind of asset and the market was on the list it was tested on, with the test&apos;s measured hit rate. Every other row says &quot;Can&apos;t tell&quot; and why in a few words: no unusual move today (the tests cover only the days after one), too new to read ({DIR_RULE.minBars} days of history needed), outside the tested list, or readings that failed their test{failedLine ? ` (${failedLine})` : ""}.
          {tooNewCoins > 0 ? ` ${tooNewCoins} coin${tooNewCoins === 1 ? " has" : "s have"} fewer than 30 days of trading, too few for a usual volume, so ${tooNewCoins === 1 ? "it is" : "they are"} not counted as unusual.` : ""}
        </p>
      )}
      {!loading && ordered.length > 0 && !shown.length && <p className="px-4 py-2 text-sm text-muted">No row has a tested lean right now.</p>}
      {shown.length > 0 && assetTable(shown)}
      {noLean.length > 0 && (
        <Fold summary={`No tested lean (${noLean.length})`} hint={reasons.map((x) => x.words).join(", ")} className="border-t border-border">
          {assetTable(shownRest)}
          {noLean.length > SHOW && (
            <p className="px-4 py-2 text-xs">
              <button type="button" className="min-h-8 underline" onClick={() => setAll((v) => !v)}>{all ? `Show the first ${SHOW}` : `Show all ${noLean.length}`}</button>
            </p>
          )}
        </Fold>
      )}
      <Fold summary="Filters and what the readings are" lazy>
        <div className="space-y-2 px-4 pb-3 text-xs">
          <label className="inline-flex min-h-9 items-center gap-2 text-muted">
            <input type="checkbox" checked={onlyUnusual} onChange={(e) => setOnlyUnusual(e.target.checked)} /> Only assets moving unusually today or carrying a tested signal
          </label>
          <label className="ml-4 inline-flex min-h-9 items-center gap-2 text-muted">
            <input type="checkbox" checked={onlyAgree} onChange={(e) => setOnlyAgree(e.target.checked)} /> Only rows whose readings agree (2 or more one way, none the other; this agreement failed its test except where a row says "passed")
          </label>
          <label className="ml-4 inline-flex min-h-9 items-center gap-2 text-muted">
            <input type="checkbox" checked={byTally} onChange={(e) => setByTally(e.target.checked)} /> Sort by the readings' tally, most pointing up first (failed its test; a description, not a ranking)
          </label>
          <ul className="list-disc pl-4 text-muted">
            {(Object.keys(A_WORDS) as AId[]).map((k) => (
              <li key={k}>
                <b className="text-fg">{A_WORDS[k].name}</b> ({A_WORDS[k].tech}): {A_WORDS[k].line}. Coins: {TRUST_WORDS[readingTrust(k, "coin")]}{A_WORDS[k].coinsOnly ? "" : `; futures: ${TRUST_WORDS[readingTrust(k, "commodity")]}`}.
              </li>
            ))}
            <li><b className="text-fg">Trend template</b> (futures): {breakoutResults.classes.futures?.rules.find((x) => x.id === "trendTemplate")?.verdict === "PASS" ? `${passWord("2026-12-05-breakout-rules-history")} (a registered history test)` : "tested"} (2026-12-05-breakout-rules-history).</li>
          </ul>
          <p className="text-xs text-muted">
            <b className="text-fg">Up or down after an unusual move.</b> Six readings, each with a sign fixed before the test: 3-month trend and the year&apos;s momentum (up points up), place in the year (top fifth up, bottom fifth down; futures and currencies), an over-stretched move (3+ times its usual daily swing points the other way), volume confirming the move (coins), and market fear (VIX in its top tenth points up, bottom tenth down; coins, commodities, indexes). A row&apos;s tally counts them; &quot;–&quot; means not read. {DIR.vote.headline} {DIR.logit.headline}
          </p>
          <WideTable className="overflow-x-auto">
            <table className="w-full min-w-[40rem] text-xs">
              <thead>
                <tr className="border-b border-border text-left text-muted">
                  <th scope="col" className="px-2 py-1 font-medium">Kind</th>
                  <th scope="col" className="px-2 py-1 text-right font-medium">Vote, 5 days: right</th>
                  <th scope="col" className="px-2 py-1 text-right font-medium">Same way as the move</th>
                  <th scope="col" className="px-2 py-1 text-right font-medium">Model, best horizon: right</th>
                  <th scope="col" className="px-2 py-1 font-medium">Verdict</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {DIR_CLASSES.map((c) => {
                  const v = DIR.vote.judge.find((x) => x.cls === c && x.h === 5);
                  const best = shownCell(DIR.logit.judge, c);
                  const ok = [...DIR.vote.judge, ...DIR.logit.judge].filter((x) => x.cls === c && x.verdict === "PASSED");
                  return (
                    <tr key={c}>
                      <td className="px-2 py-1">{CLASS_WORDS[c]}</td>
                      <td className="px-2 py-1 text-right font-mono">{in100(v?.model.hit)}</td>
                      <td className="px-2 py-1 text-right font-mono">{in100(v?.sameWay.hit)}</td>
                      <td className="px-2 py-1 text-right font-mono">{best ? `${in100(best.model.hit)} (${classDays(c, best.h)})` : "–"}</td>
                      <td className="px-2 py-1">{ok.length ? `passed: ${ok.map((x) => `model at ${classDays(c, x.h)}`).join(", ")}` : "nothing passed"}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </WideTable>
          <Fold summary="Every reading the site holds, and whether it could be tested" hint={`checked ${INVENTORY_CHECKED}`} lazy>
            <WideTable className="overflow-x-auto">
              <table className="w-full min-w-[48rem] text-xs">
                <thead>
                  <tr className="border-b border-border text-left text-muted">
                    <th scope="col" className="px-2 py-1 font-medium">Kind of asset</th>
                    <th scope="col" className="px-2 py-1 font-medium">Reading</th>
                    <th scope="col" className="px-2 py-1 font-medium">Source</th>
                    <th scope="col" className="px-2 py-1 font-medium">History (point in time)</th>
                    <th scope="col" className="px-2 py-1 font-medium">Delay</th>
                    <th scope="col" className="px-2 py-1 font-medium">Tested?</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {INVENTORY.map((x, k) => (
                    <tr key={k} className="align-top">
                      <td className="px-2 py-1">{x.cls}</td>
                      <td className="px-2 py-1">{x.reading} <span className="text-muted">({x.kind})</span></td>
                      <td className="px-2 py-1">{x.source}</td>
                      <td className="px-2 py-1">{x.history}</td>
                      <td className="px-2 py-1">{x.lag}</td>
                      <td className="px-2 py-1">{x.tested}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </WideTable>
          </Fold>
          <p className="text-xs text-muted">
            Unusual means a day&apos;s move at least twice the asset&apos;s typical daily move (its last 20 sessions), a coin trading at least twice its 30-day average volume, or a price at the edge of its year. Coins: Coinbase 24-hour stats (Binance where Coinbase has none), traded $1M or more{coins?.at ? `, read ${new Date(coins.at).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" })}` : ""}. Futures and currencies: a year of Yahoo daily closes{futData?.pricesAt ? `, read ${new Date(futData.pricesAt).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" })}` : ""}. Round-3 readings: two years of Yahoo daily bars per coin and future, read once after each close by the breakout collector. Not advice.
          </p>
        </div>
      </Fold>
    </section>
  );
}
