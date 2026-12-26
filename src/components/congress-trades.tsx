// Politicians' trades (House): the Markets tab, the Today card, the stock page's Politicians panel and the chip on
// stock rows. Every row is a disclosed fact. Nothing here is a signal: the registered history test did not pass, and
// the six later tests (clusters, fast filers, sells, members' records, self-directed buys, the tab's own score) did not either; only a
// PASSED part could be called an indicator, and even then buying windows, picks and scores do not read these rows.
// Non-commercial (5 U.S.C. 13107(c)): the CSV is for the reader's own use and carries the law line.
// Round 3 (owner 2026-12-07 "Upgrade the politicians tab"): the whole 2022-2026 record (buys and sales), "Stocks only"
// by default, who chose each trade, rows that read as sentences, short committee names, the views each led by a
// plain sentence, a Late filers list, and the filters folded behind one "Filter" button with searchable pickers.
// Dates and numbers are written by hand (congress-who.ts), never by the browser's locale.
import { TabLead } from "@/components/ui/tab-lead";
import { congressLead } from "@/lib/tab-leads";
import { StockSignal, useSignalCells } from "@/components/signals-today";
import { usePhoneRows } from "@/components/ui/phone-list";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { useServerFn } from "@tanstack/react-start";
import { Line, LineChart, ReferenceDot, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Pill } from "@/components/ui/pill";
import { Fold } from "@/components/ui/fold";
import { SortTh, type SortState } from "@/components/ui/sort-th";
import { sortRows, type SortValue } from "@/components/ui/data-table-sort";
import {
  loadCongressActivity,
  loadCongressForward,
  loadCongressLean,
  loadCongressMember,
  loadCongressStock,
  loadCongressSummary,
  loadCongressTrades,
  type CongressFilters,
  type CongressLeanLoad,
  type CongressLoad,
  type CongressMember,
  type LeanBrief,
  type LeanFilters,
  type MemberLean,
  type StockLean,
  type CongressStockLoad,
  type CongressSummaryLoad,
  type StockActivity,
  type StockSum,
  type TradeView,
} from "@/lib/congress-trades.functions";
import { loadSeries } from "@/lib/market.functions";
import { LAW_LINE, SENATE_LINE, UNTESTED_LINE, aheadOfSpy, changeSince } from "@/lib/congress-trades";
import { SenateTrades } from "@/components/senate-trades";
import { FAST_DAYS, LEAD_LINE, MIN_RECORD, activityLine, toCsv } from "@/lib/congress-signals";
import { JURISDICTION } from "@/lib/congress-committees";
import { LEGAL_DAYS, WHO_LABEL, WHO_ORDER, amountShort, committeeShort, fmtDay, fmtInt, fmtPct, fmtPrice, sentenceParts, sinceLine, splitLine, type Who, type WhoSplit } from "@/lib/congress-who";
import { congressTradesResults } from "@/lib/congress-trades-results";
import { congressClustersResults, congressFastFilersResults, congressMemberRecord, congressPersistenceResults, congressSellsResults } from "@/lib/congress-signals-results";
import { congressSelfDirectedResults } from "@/lib/congress-self-directed-results";
import { useLivePrices, type LivePrice } from "@/lib/use-live-prices";
import { LEAN_FORWARD_ID, LEAN_HISTORY_ID, leanBadge, leanLabel, type LeanResults } from "@/lib/congress-lean";
import { tallyWords } from "@/lib/congress-lean-forward";
import { congressLeanResults } from "@/lib/congress-lean-results";
import { PHONE_ROWS, phoneHidden } from "@/lib/tabs2-a";

const DASH = "–";
const ok = (x: number | null | undefined): x is number => typeof x === "number" && Number.isFinite(x);
const tone = (x: number | null | undefined) => (ok(x) ? (x > 0 ? "text-up" : x < 0 ? "text-down" : "") : "text-muted");
/** A time of day in New York, written by hand ("4:59 PM ET"). */
const clock = (ms: number | null | undefined) => {
  if (!ok(ms)) return DASH;
  const parts = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", hour: "numeric", minute: "2-digit", hour12: true }).formatToParts(new Date(ms));
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
  return `${get("hour")}:${get("minute")} ${get("dayPeriod")} ET`;
};
const money = (n: number) => (n >= 1_000_000 ? `$${(n / 1_000_000).toFixed(1)}M` : n >= 1_000 ? `$${fmtInt(Math.round(n / 1_000))}K` : `$${fmtInt(n)}`);
const TX_WORD: Record<string, string> = { buy: "Buy", sell: "Sale", "partial sale": "Partial sale", exchange: "Exchange" };
const isSell = (tx: string) => tx === "sell" || tx === "partial sale";
const plural = (n: number, one: string, many: string) => `${fmtInt(n)} ${n === 1 ? one : many}`;

type Scored = { status?: string; verdict?: string; headline?: string };
const TESTS: Array<{ id: string; name: string; r: Scored }> = [
  { id: "2026-12-07-congress-trades-history", name: "Copying disclosed buys", r: congressTradesResults as Scored },
  { id: congressClustersResults.registerId, name: "3 or more members buying the same stock within 30 days", r: congressClustersResults as Scored },
  { id: congressFastFilersResults.registerId, name: `Buys disclosed within ${FAST_DAYS} days of the trade`, r: congressFastFilersResults as Scored },
  { id: congressSellsResults.registerId, name: "Disclosed sales as a warning", r: congressSellsResults as Scored },
  { id: congressPersistenceResults.registerId, name: "Members who did well before doing well again", r: congressPersistenceResults as Scored },
  { id: congressSelfDirectedResults.registerId, name: "Buys the members chose themselves (not managed accounts)", r: congressSelfDirectedResults as Scored },
  { id: congressLeanResults.registerId, name: "This tab's own score: the 10 stocks recent trades lean to most, and the 10 they lean away from", r: congressLeanResults as Scored },
];
const verdictWord = (r: Scored) => (r.status !== "scored" ? "not yet scored" : r.verdict === "void" ? "void" : /^too few/i.test(r.headline ?? "") ? "too few to tell" : r.verdict === "did not pass" ? "no edge" : r.verdict === "passed" ? "passed" : "passed in part");
const anyPassed = TESTS.some((t) => t.r.status === "scored" && (t.r.verdict === "passed" || t.r.verdict === "passed in part"));

/** Whether the history test passed any part; the page's label follows it. */
export function congressTested(): { passed: boolean; line: string } {
  const r = congressTradesResults as Scored;
  if (r.status !== "scored") return { passed: false, line: UNTESTED_LINE };
  if (r.verdict === "did not pass") return { passed: false, line: `Tested on 2022-2026 history and did not beat SPY: ${r.headline ?? ""} Shown as context only; not used in any score, pick or buying window.` };
  return { passed: true, line: `${r.headline ?? ""} History only; not used in any score, pick or buying window.` };
}

/** The one-line label for small blocks (Today, the stock page, the chip). */
function shortLabel(): string {
  const r = congressTradesResults as Scored;
  if (r.status !== "scored") return UNTESTED_LINE;
  return r.verdict === "did not pass" ? "untested as a signal: the House test found no edge" : congressTested().line;
}

/** The plain first block: what the data shows and how far to trust it. */
function LeadBlock({ compact = false }: { compact?: boolean }) {
  return (
    <div className="rounded-lg border border-border bg-bg p-3">
      <p className="text-sm font-medium text-fg">{LEAD_LINE}</p>
      {!compact && (
        <>
          <ul className="mt-2 space-y-0.5 text-xs text-muted">
            {TESTS.map((t) => (
              <li key={t.id} title={`${t.r.headline ?? ""} (register ${t.id})`}>
                <span className={verdictWord(t.r) === "passed" ? "text-up" : "text-fg"}>{t.name}:</span> {verdictWord(t.r)}
              </li>
            ))}
          </ul>
          <p className="mt-2 text-xs text-muted">
            {anyPassed
              ? "Only a test that passed may be read as an indicator; see the Tests tab. Nothing here feeds picks, buying windows or scores."
              : "None of these tests passed, so nothing on this tab is an indicator: it is the public record, shown as context. Nothing here feeds picks, buying windows or scores. Not advice."}
          </p>
          <p className="mt-1 text-xs text-muted">
            Newest test, buys the members chose themselves: {congressSelfDirectedResults.headline}
          </p>
        </>
      )}
    </div>
  );
}

// ------------------------------------------------------------------ what recent trades point to (congress-lean.ts)

/** The score's own registered test (2026-12-12-congress-lean-history), as scripts/backtest-congress-lean.mjs scored it: every reading carries its verdict. */
const LEAN_RESULTS: LeanResults = congressLeanResults;
const LEAN_BADGE = leanBadge(LEAN_RESULTS);
/** "this ranking ..." in a sentence. */
const LEAN_SAID = LEAN_BADGE.word === "untested" ? "is untested" : LEAN_BADGE.word === "void" ? "has no valid test" : LEAN_BADGE.word;
const LEAN_HOW = "A score from the stock trades made public in the last 90 days: members buying minus members selling (each counted once), weighted by size, how recent, how fast the disclosure followed the trade, who chose it, committee overlap and first-time buys. A ranking of the public record, not advice: no order, no size.";
const shortName = (asset: string) => asset.replace(/\s+-\s+(Common Stock|Ordinary Shares|Class [A-Z] (Common Stock|Ordinary Shares)|Series [A-Z] Common Stock|American Depositary Shares).*$/i, "").replace(/\s+Common Stock$/i, "").trim();
const leanTone = (l: { lean: string }) => (/buying/.test(l.lean) ? "text-up" : /selling/.test(l.lean) ? "text-down" : "text-fg");

/** The badge beside every reading: what the score's own test says about it. */
function LeanBadgeTag() {
  return (
    <span className="whitespace-nowrap rounded border border-border px-1 text-[11px] text-muted" title={LEAN_BADGE.line}>
      {LEAN_BADGE.word}
    </span>
  );
}

/** One line: "Members' recent trades in NVDA: net buying (4 buyers, 1 seller, 90 days) · untested · as of Dec 12". */
const asOfDay = (day: string) => fmtDay(day, Number(day.slice(0, 4)));
function LeanField({ lean, asOf, ticker, className = "" }: { lean: LeanBrief | null | undefined; asOf: string; ticker?: string | null; className?: string }) {
  if (!lean) return null;
  return (
    <span className={className} title={`${lean.words}. ${LEAN_HOW} As of ${fmtDay(asOf)}, from disclosures up to ${fmtDay(lean.newest)}. ${LEAN_BADGE.line}`}>
      Members' recent trades{ticker ? ` in ${ticker}` : ""}: <span className={leanTone(lean)}>{lean.short}</span> · <LeanBadgeTag /> <span className="text-muted">· as of {asOfDay(asOf)}</span>
    </span>
  );
}

/** A member's own recent trades in words, with the tickers clickable. */
function MemberLeanLine({ recent, asOf, onTicker }: { recent: MemberLean | null | undefined; asOf?: string; onTicker?: (t: string) => void }) {
  if (!recent) return <span className="text-muted">No stock trade made public in the last 90 days</span>;
  const list = (rows: MemberLean["buying"], max = 3) => (
    <>
      {rows.slice(0, max).map((r, i) => (
        <span key={r.ticker}>
          {i ? ", " : ""}
          {onTicker ? (
            <button type="button" className="cell-tap font-mono underline decoration-dotted" title={`${rangeOf(r.lo, r.hi, false)}, newest made public ${fmtDay(r.newest)}`} onClick={() => onTicker(r.ticker)}>
              {r.ticker}
            </button>
          ) : (
            <span className="font-mono">{r.ticker}</span>
          )}
        </span>
      ))}
      {rows.length > max ? ` and ${rows.length - max} more` : ""}
    </>
  );
  return (
    <span title={`${recent.words}. This member's own stock trades made public in the last 90 days${asOf ? `, as of ${fmtDay(asOf)}` : ""}; each stock on the side of their net dollars. ${LEAN_BADGE.line}`}>
      {recent.buying.length > 0 && (
        <>
          <span className="text-up">buying</span> {list(recent.buying)}
        </>
      )}
      {recent.buying.length > 0 && recent.selling.length > 0 ? "; " : ""}
      {recent.selling.length > 0 && (
        <>
          <span className="text-down">selling</span> {list(recent.selling)}
        </>
      )}{" "}
      <LeanBadgeTag />
    </span>
  );
}

const LEAN_AMOUNTS: Array<[string, number | null]> = [["any amount", null], ["$15K and up", 15000], ["$50K and up", 50000], ["$100K and up", 100000], ["$250K and up", 250000], ["$1M and up", 1000000]];

/** One ranked stock: the lean in words, the score's parts as chips, and the price since the first of those disclosures against the S&P 500. */
function LeanItem({ s, rank, live, spy, thisYear, onTicker }: { s: StockLean; rank: number; live: LivePrice | null; spy: LivePrice | null; thisYear: number; onTicker: (t: string) => void }) {
  const since = changeSince(s.pxFirst, live?.price ?? null);
  const spySince = changeSince(s.spyFirst, spy?.price ?? null);
  const vs = ok(since) && ok(spySince) ? since - spySince : null;
  const people = s.score < 0 ? s.sellerNames : s.buyerNames;
  return (
    <li className="border-t border-border py-2 first:border-t-0">
      <p className="text-sm">
        <span className="text-muted">{rank}.</span>{" "}
        <button type="button" className="cell-tap font-mono font-medium underline decoration-dotted" onClick={() => onTicker(s.ticker)} title={`${s.asset}: every member who traded it`}>
          {s.ticker}
        </button>{" "}
        <span className="text-xs text-muted" title={s.asset}>
          {s.asset !== s.ticker ? shortName(s.asset) : ""}
        </span>
      </p>
      <p className="text-sm">
        <span className={`font-medium ${leanTone(s)}`}>{leanLabel(s, LEAN_BADGE)}.</span>{" "}
        <span title={`${s.score < 0 ? "Selling" : "Buying"}: ${people.join(", ") || DASH}`}>
          {s.words.replace(/^[^:]+: /, "").replace(/, newest disclosure .*$/, "")}, newest disclosure {fmtDay(s.newest, thisYear)}.
        </span>
      </p>
      <p className="mt-1 flex flex-wrap gap-1">
        {s.chips.map((c) => (
          <span key={c.key} className="rounded border border-border px-1.5 py-0.5 text-[11px] text-muted" title={c.title}>
            {c.label}
          </span>
        ))}
        <span className="rounded border border-border px-1.5 py-0.5 font-mono text-[11px] text-muted" title="Buyers' weights minus sellers' weights, plus or minus 1 for a group of 3 or more. At +1 or more the reading is net buying; at -1 or less net selling.">
          score {s.score > 0 ? "+" : s.score < 0 ? "−" : ""}
          {Math.abs(s.score).toFixed(2)}
        </span>
      </p>
      <p className="mt-0.5 text-xs text-muted" title={`From the stored close after the first of these disclosures${s.pxFirstDay ? ` (${fmtDay(s.pxFirstDay)})` : ""} to the live price; the S&P 500 is SPY over the same span. No cost taken off. What happened, not a forecast.`}>
        Since the first of these disclosures ({fmtDay(s.first, thisYear)}):{" "}
        {ok(since) ? (
          <>
            <span className={tone(since)}>{fmtPct(since)}</span>
            {ok(vs) ? (
              <>
                , <span className={tone(vs)}>{Math.abs(vs * 100).toFixed(1)} points {vs >= 0 ? "better" : "worse"}</span> than the S&P 500
              </>
            ) : (
              " (the S&P 500 comparison is missing)"
            )}
            {ok(live?.price) ? ` · ${fmtPrice(live!.price)} now (${clock(live?.asOf ?? null)})` : ""}
          </>
        ) : (
          `${DASH} (${s.pxFirst == null ? "the close after it is not stored yet" : "no live price here"})`
        )}
      </p>
    </li>
  );
}

/** The field at the top of the tab: the ten stocks members' recent trades lean to most, and the ten they lean away from. */
function LeanBlock({ committees, onTicker }: { committees: Array<{ code: string; name: string; short: string }>; onTicker: (t: string) => void }) {
  const fetchLean = useServerFn(loadCongressLean);
  const [f, setF] = useState<LeanFilters>({});
  const [load, setLoad] = useState<CongressLeanLoad | null>(null);
  const [all, setAll] = useState(false);
  useEffect(() => {
    let alive = true;
    fetchLean({ data: f })
      .then((l) => alive && setLoad(l))
      .catch(() => alive && setLoad({ lean: null, unavailable: "did not load" }));
    return () => {
      alive = false;
    };
  }, [fetchLean, f]);
  const lean = load?.lean ?? null;
  const tickers = useMemo(() => (lean ? [...new Set([...lean.bought, ...lean.sold].map((s) => s.ticker)), "SPY"] : []), [lean]);
  const live = useLivePrices(tickers, []);
  const spy = live.prices.get("SPY") ?? null;
  const set = (patch: Partial<LeanFilters>) => setF((cur) => ({ ...cur, ...patch }));
  const n = all ? 10 : 5;
  const active = !!(f.party || f.committee || f.ownOnly || f.minMembers || f.minDollars || f.sector);
  return (
    <section className="mt-3 rounded-lg border border-border bg-bg p-3" aria-label="What recent trades point to">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="text-base font-semibold">What recent trades point to</h3>
        <Pill tone={LEAN_BADGE.tone} title={LEAN_BADGE.line}>
          {LEAN_BADGE.word}
        </Pill>
      </div>
      <p className="mt-1 text-xs text-muted" title={LEAN_BADGE.line}>
        {LEAN_HOW} {LEAN_BADGE.brief}
      </p>
      {!load && <p className="mt-2 text-sm text-muted">Loading…</p>}
      {load?.unavailable && <p className="mt-2 text-sm text-muted">This did not load ({load.unavailable}).</p>}
      {lean && (
        <>
          {!lean.filtered && <TabLead className="mt-2" text={congressLead(lean.bought, lean.sold)} />}
          <p className="mt-1 text-xs text-muted">
            As of {fmtDay(lean.asOf, lean.thisYear)}: {plural(lean.scored, "stock", "stocks")} {lean.filtered ? "in this filtered view" : `scored from ${plural(lean.rows, "stock trade", "stock trades")} made public in the last 90 days`}; the newest disclosure on file is {lean.newest ? fmtDay(lean.newest, lean.thisYear) : DASH}. House only.
            {lean.filtered ? " Filtered view: the score's test is of the unfiltered list." : ""}
          </p>
          <Fold summary={active ? "Filter (on)" : "Filter"} hint="party, committee, own choice, members, dollars, sector" className="mt-2" inset>
            <div className="flex flex-wrap items-end gap-2">
              <Field label="Chamber">
                <select className={sel} value="house" disabled title="House only until the owner decides on the Senate.">
                  <option value="house">House</option>
                </select>
              </Field>
              <Field label="Party">
                <select className={sel} value={f.party ?? ""} onChange={(e) => set({ party: e.target.value || null })}>
                  <option value="">any party</option>
                  <option value="D">Democrats</option>
                  <option value="R">Republicans</option>
                  <option value="I">Independents</option>
                </select>
              </Field>
              <Field label="Committee">
                <select className={`${sel} max-w-[14rem]`} value={f.committee ?? ""} onChange={(e) => set({ committee: e.target.value || null })}>
                  <option value="">any committee</option>
                  {committees.map((c) => (
                    <option key={c.code} value={c.code} title={c.name}>
                      {c.short}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Sector">
                <select className={`${sel} max-w-[14rem]`} value={f.sector ?? ""} onChange={(e) => set({ sector: e.target.value || null })}>
                  <option value="">any sector</option>
                  {lean.sectors.map((x) => (
                    <option key={x} value={x}>
                      {x}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Members on that side">
                <select className={sel} value={f.minMembers ?? 1} onChange={(e) => set({ minMembers: Number(e.target.value) > 1 ? Number(e.target.value) : null })}>
                  {[1, 2, 3, 5].map((k) => (
                    <option key={k} value={k}>
                      {k === 1 ? "any number" : `${k} or more`}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Dollars (band midpoints)">
                <select className={sel} value={f.minDollars ?? ""} onChange={(e) => set({ minDollars: e.target.value ? Number(e.target.value) : null })}>
                  {LEAN_AMOUNTS.map(([label, v]) => (
                    <option key={label} value={v ?? ""}>
                      {label}
                    </option>
                  ))}
                </select>
              </Field>
              <label className="flex min-h-11 items-center gap-1.5 text-xs">
                <input type="checkbox" checked={f.ownOnly === true} onChange={(e) => set({ ownOnly: e.target.checked })} />
                own choice only (no managed accounts)
              </label>
              {active && (
                <button type="button" className="min-h-11 text-xs underline" onClick={() => setF({})}>
                  clear
                </button>
              )}
            </div>
          </Fold>
          <div className="mt-2 grid gap-4 md:grid-cols-2">
            {(["bought", "sold"] as const).map((k) => (
              <div key={k}>
                <h4 className="text-sm font-medium">{k === "bought" ? "Most bought by House members lately" : "Most sold lately (a caution list)"}</h4>
                <p className="text-xs text-muted">
                  {k === "bought"
                    ? `Copying disclosed buys has not beaten the market (tested: ${verdictWord(congressTradesResults as Scored)}); this ranking ${LEAN_SAID}.`
                    : `Disclosed sales were tested as a warning: ${verdictWord(congressSellsResults as Scored)}; this ranking ${LEAN_SAID}.`}
                </p>
                {lean[k].length === 0 ? (
                  <p className="mt-1 text-sm text-muted">{active ? "Nothing matches these filters." : `No stock leans to ${k === "bought" ? "buying" : "selling"} on the trades made public in the last 90 days.`}</p>
                ) : (
                  <ol className="mt-1">
                    {lean[k].slice(0, n).map((s, i) => (
                      <LeanItem key={s.ticker} s={s} rank={i + 1} live={live.prices.get(s.ticker) ?? null} spy={spy} thisYear={lean.thisYear} onTicker={onTicker} />
                    ))}
                  </ol>
                )}
                {lean[k].length > 0 &&
                  (() => {
                    // tabs7: the list against the S&P 500 at a glance, from the same figures as each row's own line.
                    const sum = aheadOfSpy(lean[k].slice(0, n).map((s) => ({ pxFirst: s.pxFirst, now: live.prices.get(s.ticker)?.price ?? null, spyFirst: s.spyFirst })), spy?.price ?? null);
                    return sum.n ? (
                      <p className="mt-1 text-xs text-muted" title="Each stock from the stored close after the first of its disclosures to the live price, minus SPY over the same span; no cost taken off. What happened, not a forecast.">
                        Of these {sum.n} with a price both then and now, {sum.ahead} {sum.ahead === 1 ? "is" : "are"} ahead of the S&P 500 since the first disclosure; the median is {Math.abs((sum.median as number) * 100).toFixed(1)} points {(sum.median as number) >= 0 ? "better" : "worse"}.
                      </p>
                    ) : null;
                  })()}
              </div>
            ))}
          </div>
          {(lean.bought.length > 5 || lean.sold.length > 5) && (
            <button type="button" className="mt-1 min-h-11 text-xs underline" onClick={() => setAll((x) => !x)}>
              {all ? "Show the top 5" : "Show the top 10"}
            </button>
          )}
          <p className="mt-1 text-xs text-muted">
            The rule and its test were written down before any result (register {LEAN_HISTORY_ID}; forward record {LEAN_FORWARD_ID}: {tallyWords(lean.record ?? null)}). Amounts are the ranges the law asks for. Prices now are the site's live feed (SPY {spy ? `${fmtPrice(spy.price)} at ${clock(spy.asOf)}` : "not streaming yet"}); the close after the first disclosure is a stored close. Not advice.
          </p>
        </>
      )}
    </section>
  );
}

/** "Who chose: member's own 120 · spouse 80 · managed account 12" with the meaning on hover. */
function SplitLine({ split, lead = "Who chose these trades" }: { split: WhoSplit; lead?: string }) {
  return (
    <p className="text-xs text-muted" title={`From the filing's owner field and its own words: ${WHO_ORDER.map((k) => WHO_LABEL[k]).join("; ")}. A managed account is one the filing says someone else runs.`}>
      {lead}: {splitLine(split)}
    </p>
  );
}

function WhoTag({ v }: { v: TradeView }) {
  return (
    <span className={v.who === "managed" ? "text-fg" : ""} title={v.whyManaged ? `${v.whyManaged}${v.who === "managed" && v.owner !== "self" ? ` (the owner field says ${v.owner})` : ""}.` : "From the report's owner field."}>
      {WHO_LABEL[v.who]}
    </span>
  );
}

/** The stock's move since the trade and since the disclosure, each against SPY over the same span. */
function moves(v: TradeView, live: LivePrice | null, spy: LivePrice | null) {
  const now = live?.price ?? null;
  const spyNow = spy?.price ?? null;
  const sinceTrade = changeSince(v.pxTrade, now);
  const spySinceTrade = changeSince(v.spyTrade, spyNow);
  const sinceDisclosed = changeSince(v.pxDisclosed, now);
  const spySinceDisclosed = changeSince(v.spyDisclosed, spyNow);
  return {
    now,
    sinceTrade,
    vsTrade: ok(sinceTrade) && ok(spySinceTrade) ? sinceTrade - spySinceTrade : null,
    sinceDisclosed,
    vsDisclosed: ok(sinceDisclosed) && ok(spySinceDisclosed) ? sinceDisclosed - spySinceDisclosed : null,
  };
}

const PUBLIC_TITLE = (v: TradeView) => `From the first close after the disclosure${v.pxDisclosedDay ? ` (${fmtDay(v.pxDisclosedDay)})` : ""} to the live price: what a reader could have caught. The S&P 500 is SPY over the same span. No cost taken off.`;

/** One trade as a sentence, then its moves, then who chose it, the committees and the report. Phones and desktops alike. */
function TradeItem({ v, live, spy, thisYear, lean, leanAsOf, onMember, onTicker, onOpen, read, className = "" }: { className?: string; read?: ReturnType<typeof useSignalCells>; v: TradeView; live: LivePrice | null; spy: LivePrice | null; thisYear: number; lean?: LeanBrief | null; leanAsOf?: string; onMember?: (b: string) => void; onTicker?: (t: string) => void; onOpen?: (symbol: string) => void }) {
  const p = sentenceParts(v, thisYear);
  const m = moves(v, live, spy);
  const txTone = v.tx === "buy" ? "text-up" : isSell(v.tx) ? "text-down" : "";
  return (
    <li className={`border-t border-border py-2 first:border-t-0 ${className}`}>
      <p className="text-sm">
        {v.bioguide && onMember ? (
          <button type="button" className="cell-tap text-left font-medium underline decoration-dotted" onClick={() => onMember(v.bioguide!)}>
            {p.who}
          </button>
        ) : (
          <span className="font-medium">{p.who}</span>
        )}{" "}
        <span className={`font-medium ${txTone}`}>{p.verb}</span> {p.amount} of{" "}
        {v.ticker && onTicker ? (
          <button type="button" className="cell-tap underline decoration-dotted" onClick={() => onTicker(v.ticker!)} title={`${v.asset}: every member who traded it`}>
            {p.what}
          </button>
        ) : (
          <span title={v.asset}>{p.what}</span>
        )}
        {p.rest}
      </p>
      {v.ticker && (
        <p className="text-xs" title={PUBLIC_TITLE(v)}>
          <span className={tone(m.vsDisclosed)}>{sinceLine(m.sinceDisclosed, m.vsDisclosed)}</span>
          {ok(m.now) && (
            <span className="text-muted">
              {" "}
              {v.ticker} {fmtPrice(m.now)} now ({live?.source === "stream" ? "live stream" : "price feed"}, {clock(live?.asOf ?? null)}).
            </span>
          )}
          {ok(m.sinceTrade) && (
            <span className="text-muted" title="From the close on the trade date. The trade was not public then, so no reader could have caught this move.">
              {" "}
              From the trade date: {fmtPct(m.sinceTrade)}
              {ok(m.vsTrade) ? `, ${Math.abs(m.vsTrade * 100).toFixed(1)} points ${m.vsTrade >= 0 ? "better" : "worse"} than the S&P 500` : ""} (not knowable then).
            </span>
          )}
        </p>
      )}
      {v.ticker && lean && leanAsOf && (
        <p className="text-xs">
          <LeanField lean={lean} asOf={leanAsOf} ticker={v.ticker} />
        </p>
      )}
      {/* tabs11: the stock's one BUY or NOT A BUY today (its Screener row's reading), beside the disclosure; a member's trade is not a reading. */}
      {v.ticker && read && (
        <p className="text-xs"><span className="text-muted">The site&apos;s reading of {v.ticker} today: </span><StockSignal symbol={v.ticker} read={read} page={false} /></p>
      )}
      <p className="mt-0.5 text-xs text-muted">
        <WhoTag v={v} />
        {v.committees ? (
          <span title={`${v.committeesFull}. Seats ${v.seatsKind === "mid-Congress" ? `from the mid-Congress list of ${fmtDay(v.seatsAsOf)}` : `as stored ${fmtDay(v.seatsAsOf)}${v.seatsExact ? "" : " (the earliest stored list)"}`}.`}> · Committees: {v.committees}</span>
        ) : v.bioguide ? (
          v.seatsAsOf ? " · no committee seats" : " · committees not known for this date"
        ) : (
          " · member not matched, committees not shown"
        )}
        {v.leadership ? ` · ${v.leadership}` : ""}
        {v.overlapWords && <span className="text-primary" title="The site's own committee-to-sector map, not an official list. Committee overlap was tested: no edge."> · Committee overlap: {v.overlapWords}</span>}
        {v.late != null && <span className="text-fg"> · {v.late} {v.late === 1 ? "day" : "days"} past the {LEGAL_DAYS}-day limit</span>}
        {v.description && v.who !== "managed" && <span title={v.description}> · “{v.description.length > 80 ? `${v.description.slice(0, 78)}…` : v.description}”</span>}
        {" · "}
        <a className="cell-tap underline" href={v.pdf} target="_blank" rel="noreferrer noopener">
          report
        </a>
        {v.ticker && onOpen && (
          <>
            {" · "}
            <button type="button" className="cell-tap underline" onClick={() => onOpen(v.ticker!)}>
              chart
            </button>
          </>
        )}
      </p>
    </li>
  );
}

/** Rows as sentences; the live prices for their tickers and SPY. */
function TradeList({ rows, thisYear, leans, leanAsOf, onMember, onTicker, onOpen }: { rows: TradeView[]; thisYear: number; leans?: Record<string, LeanBrief>; leanAsOf?: string; onMember?: (b: string) => void; onTicker?: (t: string) => void; onOpen?: (symbol: string) => void }) {
  const tickers = useMemo(() => [...new Set(rows.map((r) => r.ticker).filter((t): t is string => !!t)), "SPY"], [rows]);
  const live = useLivePrices(tickers, []);
  const read = useSignalCells(tickers.filter((t) => t !== "SPY"));
  const get = (t: string | null) => (t ? live.prices.get(t) ?? null : null);
  const spy = get("SPY");
  const anyTicker = rows.some((r) => r.ticker);
  // tabs2 A: a phone shows the first PHONE_ROWS trades, then the rest of the page on request (17,000 px before).
  const [expanded, setExpanded] = useState(false);
  return (
    <>
      <ul className="mt-2">
        {rows.map((v, i) => (
          <TradeItem key={v.key} className={phoneHidden(i, expanded) ? "max-sm:hidden" : ""} v={v} live={get(v.ticker)} spy={spy} thisYear={thisYear} lean={v.ticker ? leans?.[v.ticker] ?? null : null} leanAsOf={leanAsOf} onMember={onMember} onTicker={onTicker} onOpen={onOpen} read={read} />
        ))}
      </ul>
      {!expanded && rows.length > PHONE_ROWS && (
        <button type="button" className="mt-1 min-h-11 w-full rounded-md border border-border px-3 text-sm sm:hidden" onClick={() => setExpanded(true)}>
          Show the other {rows.length - PHONE_ROWS} on this page
        </button>
      )}
      {anyTicker && (
        <p className="mt-1 text-xs text-muted">
          Prices now: the site's live price feed (SPY {spy ? `${fmtPrice(spy.price)} at ${clock(spy.asOf)}` : "not streaming yet"}). Prices at the trade date and after the disclosure are stored closes. {DASH} = no price. No cost is taken off these changes.
        </p>
      )}
    </>
  );
}

/** Download the rows on screen as CSV, headed by the law line. Personal use only. */
function CsvButton({ rows }: { rows: TradeView[] }) {
  if (!rows.length) return null;
  const save = () => {
    const csv = toCsv(
      rows.map((r) => ({ ...r, whoLabel: WHO_LABEL[r.who], seats: r.committeesFull })),
      [["member", "Member"], ["party", "Party"], ["district", "District"], ["owner", "Owner"], ["whoLabel", "Who chose"], ["ticker", "Ticker"], ["asset", "Asset"], ["assetType", "Kind"], ["tx", "Trade"], ["amount", "Amount range"], ["txDate", "Traded"], ["disclosed", "Disclosed"], ["lagDays", "Days to disclose"], ["late", "Days past the 45-day limit"], ["seats", "Committees at the trade"], ["overlap", "Committee overlap"], ["leadership", "Leadership"], ["pdf", "Report"]],
      LAW_LINE,
    );
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = "house-trades-personal-use.csv";
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1_000);
  };
  return (
    <button type="button" className="rounded border border-border px-2 py-1 text-xs" onClick={save} title="For your own use only: the law forbids commercial use of these reports, resale, credit rating and soliciting.">
      Save these rows (CSV, personal use only)
    </button>
  );
}

// ------------------------------------------------------------------ filters, folded

const AMOUNTS: Array<[string, number | null]> = [["any amount", null], ["$15K and up", 15001], ["$50K and up", 50001], ["$100K and up", 100001], ["$250K and up", 250001], ["$1M and up", 1000001]];
const sel = "rounded border border-border bg-bg px-2 py-1 text-sm text-fg";

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="flex flex-col text-xs text-muted">
      {label}
      {children}
    </label>
  );
}

/** A text box that lists the matching choices under it (never a 50-line dropdown). */
function Picker<T extends { id: string; label: string; hint?: string }>({ label, placeholder, items, value, onPick }: { label: string; placeholder: string; items: T[]; value: string | null; onPick: (id: string | null) => void }) {
  const [q, setQ] = useState("");
  const chosen = value ? items.find((i) => i.id === value) ?? null : null;
  const hits = q.trim() ? items.filter((i) => `${i.label} ${i.hint ?? ""}`.toLowerCase().includes(q.trim().toLowerCase())).slice(0, 8) : [];
  return (
    <div className="flex flex-col text-xs text-muted">
      {label}
      {chosen ? (
        <span className="flex items-center gap-1 text-sm text-fg">
          {chosen.label}
          <button type="button" className="text-xs underline" onClick={() => onPick(null)}>
            change
          </button>
        </span>
      ) : (
        <>
          <input className={`${sel} w-56`} value={q} onChange={(e) => setQ(e.target.value)} placeholder={placeholder} aria-label={label} />
          {hits.length > 0 && (
            <ul className="mt-1 w-56 rounded border border-border bg-bg">
              {hits.map((i) => (
                <li key={i.id}>
                  <button
                    type="button"
                    className="w-full px-2 py-1 text-left text-sm text-fg hover:bg-primary/10"
                    onClick={() => {
                      onPick(i.id);
                      setQ("");
                    }}
                  >
                    {i.label}
                    {i.hint ? <span className="text-xs text-muted"> · {i.hint}</span> : null}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </div>
  );
}

type Opts = { members: Array<{ bioguide: string; name: string; party: string; state: string; trades: number }>; committees: Array<{ code: string; name: string; short: string }> };

/** The active filters as chips, each removable. */
function chipsOf(f: CongressFilters, opts: Opts): Array<{ label: string; clear: Partial<CongressFilters> }> {
  const out: Array<{ label: string; clear: Partial<CongressFilters> }> = [];
  if (f.tx) out.push({ label: f.tx === "buy" ? "buys" : f.tx === "sell" ? "sales" : "exchanges", clear: { tx: null } });
  if (f.who) out.push({ label: WHO_LABEL[f.who as Who] ?? f.who, clear: { who: null } });
  if (f.party) out.push({ label: f.party === "D" ? "Democrats" : f.party === "R" ? "Republicans" : "Independents", clear: { party: null } });
  if (f.assetType) out.push({ label: `${f.assetType}s`, clear: { assetType: null } });
  if (f.member) out.push({ label: opts.members.find((m) => m.bioguide === f.member)?.name ?? f.member, clear: { member: null } });
  if (f.committee) out.push({ label: opts.committees.find((c) => c.code === f.committee)?.short ?? f.committee, clear: { committee: null } });
  if (f.ticker) out.push({ label: f.ticker, clear: { ticker: null } });
  if (f.amountMin != null) out.push({ label: AMOUNTS.find(([, v]) => v === f.amountMin)?.[0] ?? `$${fmtInt(f.amountMin)} and up`, clear: { amountMin: null } });
  if (f.from) out.push({ label: `from ${fmtDay(f.from)}`, clear: { from: null } });
  if (f.to) out.push({ label: `to ${fmtDay(f.to)}`, clear: { to: null } });
  if (f.fastOnly) out.push({ label: `disclosed within ${FAST_DAYS} days`, clear: { fastOnly: false } });
  if (f.lateOnly) out.push({ label: `past the ${LEGAL_DAYS}-day limit`, clear: { lateOnly: false } });
  if (f.overlapOnly) out.push({ label: "committee overlap", clear: { overlapOnly: false } });
  if (f.q) out.push({ label: `"${f.q}"`, clear: { q: null } });
  return out;
}

function FilterFold({ f, set, opts }: { f: CongressFilters; set: (p: Partial<CongressFilters>) => void; opts: Opts }) {
  const [open, setOpen] = useState(false);
  const [qText, setQText] = useState(f.q ?? "");
  const chips = chipsOf(f, opts);
  const memberItems = useMemo(() => opts.members.map((m) => ({ id: m.bioguide, label: `${m.name} (${m.party}, ${m.state.slice(0, 2)})`, hint: plural(m.trades, "trade", "trades") })), [opts.members]);
  const committeeItems = useMemo(() => opts.committees.map((c) => ({ id: c.code, label: c.short, hint: c.short !== c.name ? c.name : undefined })), [opts.committees]);
  return (
    <div className="mt-3">
      <div className="flex flex-wrap items-center gap-1">
        <button type="button" className={`rounded border px-2 py-1 text-xs ${open ? "border-primary text-primary" : "border-border"}`} aria-expanded={open} onClick={() => setOpen((o) => !o)}>
          Filter{chips.length ? ` (${chips.length})` : ""}
        </button>
        {chips.map((c) => (
          <button key={c.label} type="button" className="rounded-full border border-primary/50 bg-primary/10 px-2 py-0.5 text-xs text-primary" onClick={() => set(c.clear)} title="Remove this filter">
            {c.label} ×
          </button>
        ))}
        {chips.length > 1 && (
          <button type="button" className="text-xs underline" onClick={() => set(Object.assign({}, ...chips.map((c) => c.clear)))}>
            clear all
          </button>
        )}
      </div>
      {open && (
        <div className="mt-2 flex flex-wrap items-start gap-3 rounded-lg border border-border bg-bg p-3 text-sm">
          <Field label="Trade">
            <select className={sel} value={f.tx ?? ""} onChange={(e) => set({ tx: e.target.value || null, buysOnly: false })}>
              <option value="">buys and sales</option>
              <option value="buy">buys</option>
              <option value="sell">sales (full and partial)</option>
              <option value="other">exchanges</option>
            </select>
          </Field>
          <Field label="Who chose it">
            <select className={sel} value={f.who ?? ""} onChange={(e) => set({ who: e.target.value || null })}>
              <option value="">anyone</option>
              {WHO_ORDER.map((k) => (
                <option key={k} value={k}>
                  {WHO_LABEL[k]}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Party">
            <select className={sel} value={f.party ?? ""} onChange={(e) => set({ party: e.target.value || null })}>
              <option value="">any</option>
              <option value="D">Democrat</option>
              <option value="R">Republican</option>
              <option value="I">Independent</option>
            </select>
          </Field>
          <Field label="Kind">
            <select className={sel} value={f.assetType ?? ""} onChange={(e) => set({ assetType: e.target.value || null, ...(e.target.value && !["stock", "option"].includes(e.target.value) ? { allAssets: true } : {}) })}>
              <option value="">any</option>
              <option value="stock">stocks</option>
              <option value="option">options</option>
              <option value="fund">funds</option>
              <option value="bond">bonds</option>
              <option value="crypto">crypto</option>
              <option value="other">other</option>
            </select>
          </Field>
          <Picker label="Member" placeholder="type a name or state" items={memberItems} value={f.member ?? null} onPick={(id) => set({ member: id })} />
          <Picker label="Committee at the trade" placeholder="type a committee" items={committeeItems} value={f.committee ?? null} onPick={(id) => set({ committee: id })} />
          <Field label="Ticker">
            <input className={`${sel} w-24 font-mono`} value={f.ticker ?? ""} onChange={(e) => set({ ticker: e.target.value.toUpperCase() || null })} placeholder="NVDA" />
          </Field>
          <Field label="Amount">
            <select className={sel} value={String(f.amountMin ?? "")} onChange={(e) => set({ amountMin: e.target.value ? Number(e.target.value) : null })}>
              {AMOUNTS.map(([label, v]) => (
                <option key={label} value={v == null ? "" : String(v)}>
                  {label}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Made public from">
            <input type="date" className={sel} value={f.from ?? ""} onChange={(e) => set({ from: e.target.value || null })} />
          </Field>
          <Field label="to">
            <input type="date" className={sel} value={f.to ?? ""} onChange={(e) => set({ to: e.target.value || null })} />
          </Field>
          <div className="flex flex-col gap-1 text-xs">
            <label className="flex items-center gap-1">
              <input type="checkbox" checked={!!f.fastOnly} onChange={(e) => set({ fastOnly: e.target.checked })} /> made public within {FAST_DAYS} days
            </label>
            <label className="flex items-center gap-1">
              <input type="checkbox" checked={!!f.lateOnly} onChange={(e) => set({ lateOnly: e.target.checked })} /> past the {LEGAL_DAYS}-day limit
            </label>
            <label className="flex items-center gap-1">
              <input type="checkbox" checked={!!f.overlapOnly} onChange={(e) => set({ overlapOnly: e.target.checked })} /> committee overlap only
            </label>
          </div>
          <form
            className="flex items-end gap-1"
            onSubmit={(e) => {
              e.preventDefault();
              set({ q: qText.trim() || null });
            }}
          >
            <Field label="Search">
              <input className={`${sel} w-40`} value={qText} onChange={(e) => setQText(e.target.value)} placeholder="name, company…" />
            </Field>
            <button type="submit" className="rounded border border-border px-2 py-1 text-xs">
              Go
            </button>
          </form>
        </div>
      )}
    </div>
  );
}

/** "Stocks only" (the default) or every asset; says how many rows the switch hides. */
function AssetSwitch({ f, set, hidden }: { f: CongressFilters; set: (p: Partial<CongressFilters>) => void; hidden: number }) {
  return (
    <span className="inline-flex flex-wrap items-center gap-1 text-xs">
      <span className="inline-flex overflow-hidden rounded border border-border" role="group" aria-label="Which assets">
        <button type="button" className={`px-2 py-0.5 ${!f.allAssets ? "bg-primary/10 text-primary" : "text-muted"}`} aria-pressed={!f.allAssets} onClick={() => set({ allAssets: false, assetType: f.assetType && !["stock", "option"].includes(f.assetType) ? null : f.assetType })}>
          Stocks only
        </button>
        <button type="button" className={`px-2 py-0.5 ${f.allAssets ? "bg-primary/10 text-primary" : "text-muted"}`} aria-pressed={!!f.allAssets} onClick={() => set({ allAssets: true })}>
          Include bonds, funds and other assets
        </button>
      </span>
      {!f.allAssets && hidden > 0 && <span className="text-muted">{plural(hidden, "row", "rows")} with no ticker (bonds, T-bills, private funds…) hidden</span>}
    </span>
  );
}

// ------------------------------------------------------------------ one stock

/** Daily closes for the stock from the site's price feed, with the disclosure days marked (buys up, sales down). */
function StockChart({ ticker, marks }: { ticker: string; marks: Array<{ day: string; buys: number; sells: number }> }) {
  const fetchSeries = useServerFn(loadSeries);
  const [bars, setBars] = useState<{ ticker: string; bars: Array<{ t: number; c: number }> | null; err: string | null } | null>(null);
  useEffect(() => {
    let alive = true;
    fetchSeries({ data: { id: ticker, kind: "equity", symbol: ticker, name: ticker } })
      .then((s) => alive && setBars({ ticker, bars: s.bars.map((b) => ({ t: b.t, c: b.c })), err: null }))
      .catch((e) => alive && setBars({ ticker, bars: null, err: e instanceof Error ? e.message : "no price history" }));
    return () => {
      alive = false;
    };
  }, [fetchSeries, ticker]);
  const data = useMemo(() => {
    if (!bars?.bars?.length || bars.ticker !== ticker) return null;
    const first = marks[0]?.day ?? null;
    const start = first ? Date.parse(`${first}T00:00:00Z`) - 30 * 86_400_000 : 0;
    return bars.bars.filter((b) => b.t >= start).map((b) => ({ t: b.t, c: b.c, day: new Date(b.t).toISOString().slice(0, 10) }));
  }, [bars, marks, ticker]);
  const dots = useMemo(() => {
    if (!data?.length) return [];
    return marks
      .map((m) => {
        const bar = data.find((b) => b.day >= m.day);
        return bar ? { ...m, t: bar.t, c: bar.c } : null;
      })
      .filter((x): x is NonNullable<typeof x> => !!x);
  }, [data, marks]);
  if (!bars || bars.ticker !== ticker) return <p className="mt-2 text-xs text-muted">Loading the price history…</p>;
  if (!data?.length) return <p className="mt-2 text-xs text-muted">No price history for {ticker} ({bars.err ?? "none returned"}).</p>;
  const last = data[data.length - 1];
  return (
    <div className="mt-2">
      <div className="h-48 w-full">
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
            <XAxis dataKey="t" type="number" domain={["dataMin", "dataMax"]} tickFormatter={(t: number) => fmtDay(new Date(t).toISOString().slice(0, 10))} tick={{ fontSize: 10 }} minTickGap={40} />
            <YAxis dataKey="c" domain={["auto", "auto"]} tick={{ fontSize: 10 }} width={52} tickFormatter={(c: number) => fmtPrice(c)} />
            <Tooltip labelFormatter={(t) => fmtDay(new Date(Number(t)).toISOString().slice(0, 10))} formatter={(c) => [fmtPrice(Number(c)), "close"]} />
            <Line type="monotone" dataKey="c" stroke="var(--color-chart-price)" dot={false} strokeWidth={1.5} isAnimationActive={false} />
            {dots.map((d) => (
              <ReferenceDot key={d.day} x={d.t} y={d.c} r={4} fill={d.buys >= d.sells ? "var(--color-up)" : "var(--color-down)"} stroke="none" />
            ))}
          </LineChart>
        </ResponsiveContainer>
      </div>
      <p className="text-xs text-muted">
        Daily closes from the site's price feed, newest {fmtDay(last.day)} ({fmtPrice(last.c)}). Dots: days trades were made public (green more buys, red more sales). A mark is when the public could know, not when the member traded.
      </p>
    </div>
  );
}

function StockDetail({ ticker, onMember, onOpen, onClose }: { ticker: string; onMember: (b: string) => void; onOpen?: (symbol: string) => void; onClose: () => void }) {
  const fetchStock = useServerFn(loadCongressStock);
  const [load, setLoad] = useState<CongressStockLoad | null>(null);
  const [all, setAll] = useState(false);
  useEffect(() => {
    let alive = true;
    setLoad(null);
    fetchStock({ data: { ticker } })
      .then((l) => alive && setLoad(l))
      .catch(() => alive && setLoad({ stock: null, unavailable: "did not load" }));
    return () => {
      alive = false;
    };
  }, [fetchStock, ticker]);
  const s = load?.stock ?? null;
  return (
    <section className="mt-3 rounded-xl border border-primary/40 bg-bg p-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="text-base font-semibold">
          <span className="font-mono">{ticker}</span> {s && s.asset !== ticker ? <span className="text-sm font-normal text-muted">{s.asset}</span> : null}
        </h3>
        <span className="flex gap-2 text-xs">
          {onOpen && (
            <button type="button" className="underline" onClick={() => onOpen(ticker)}>
              full chart
            </button>
          )}
          <button type="button" className="underline" onClick={onClose}>
            close
          </button>
        </span>
      </div>
      {!load && <p className="mt-2 text-sm text-muted">Loading…</p>}
      {load?.unavailable && <p className="mt-2 text-sm text-muted">This stock did not load ({load.unavailable}).</p>}
      {s && s.total === 0 && <p className="mt-2 text-sm">No House member disclosed a trade in {ticker} in the stored record (2022 to now).</p>}
      {s && s.total > 0 && (
        <>
          <p className="mt-2 text-sm">
            {plural(s.members.length, "member", "members")} disclosed {plural(s.total, "trade", "trades")} in {ticker} from {fmtDay(s.first)} to {fmtDay(s.last)}: {plural(s.buys, "buy", "buys")} and {plural(s.sells, "sale", "sales")}. {shortLabel()}.
          </p>
          <SplitLine split={s.split} />
          <p className="mt-1 text-sm">
            {s.lean ? <LeanField lean={s.lean} asOf={s.leanAsOf} /> : <span className="text-muted">Members' recent trades: none in {ticker} was made public in the last 90 days (as of {asOfDay(s.leanAsOf)}).</span>}
          </p>
          {s.lean && (
            <p className="mt-1 flex flex-wrap gap-1">
              {s.lean.chips.map((c) => (
                <span key={c.key} className="rounded border border-border px-1.5 py-0.5 text-[11px] text-muted" title={c.title}>
                  {c.label}
                </span>
              ))}
            </p>
          )}
          <StockChart ticker={ticker} marks={s.marks} />
          <div className="mt-3 overflow-x-auto">
            <table className="w-full min-w-[520px] text-left text-sm">
              <thead className="text-xs text-muted">
                <tr>
                  <th className="py-1 pr-2 font-normal">Member</th>
                  <th className="py-1 pr-2 text-right font-normal">Buys</th>
                  <th className="py-1 pr-2 text-right font-normal">Sales</th>
                  <th className="py-1 pr-2 text-right font-normal" title="Buys minus sales">Net</th>
                  <th className="py-1 pr-2 font-normal">First and last made public</th>
                  <th className="py-1 font-normal">Who chose</th>
                </tr>
              </thead>
              <tbody>
                {s.members.map((m) => (
                  <tr key={m.key} className="border-t border-border align-top">
                    <td className="py-1.5 pr-2">
                      {m.bioguide ? (
                        <button type="button" className="cell-tap text-left underline decoration-dotted" onClick={() => onMember(m.bioguide!)}>
                          {m.name}
                        </button>
                      ) : (
                        m.name
                      )}{" "}
                      <span className="text-xs text-muted">
                        ({m.party}, {m.state})
                      </span>
                    </td>
                    <td className="py-1.5 pr-2 text-right font-mono">{m.buys}</td>
                    <td className="py-1.5 pr-2 text-right font-mono">{m.sells}</td>
                    <td className={`py-1.5 pr-2 text-right font-mono ${tone(m.net)}`}>{m.net > 0 ? `+${m.net}` : m.net}</td>
                    <td className="whitespace-nowrap py-1.5 pr-2 text-xs">
                      {fmtDay(m.first, s.thisYear)}
                      {m.last !== m.first ? ` – ${fmtDay(m.last, s.thisYear)}` : ""}
                    </td>
                    <td className="py-1.5 text-xs text-muted">{splitLine(m.split)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <h4 className="mt-3 text-sm font-medium">Every disclosed trade, newest first</h4>
          <TradeList rows={all ? s.rows : s.rows.slice(0, 10)} thisYear={s.thisYear} onMember={onMember} onOpen={onOpen} />
          {s.rows.length > 10 && (
            <button type="button" className="mt-1 text-xs underline" onClick={() => setAll((x) => !x)}>
              {all ? "Show fewer" : `Show all ${s.rows.length}${s.total > s.rows.length ? ` newest of ${fmtInt(s.total)}` : ""}`}
            </button>
          )}
        </>
      )}
    </section>
  );
}

// ------------------------------------------------------------------ one member

function MemberDetail({ bioguide, onTicker, onOpen, onClose }: { bioguide: string; onTicker: (t: string) => void; onOpen?: (symbol: string) => void; onClose: () => void }) {
  const fetchMember = useServerFn(loadCongressMember);
  const fetchTrades = useServerFn(loadCongressTrades);
  const [card, setCard] = useState<CongressMember | null | undefined>(undefined);
  const [f, setF] = useState<CongressFilters>({ member: bioguide, allAssets: true, limit: 40, offset: 0 });
  const [load, setLoad] = useState<CongressLoad | null>(null);
  useEffect(() => {
    let alive = true;
    setCard(undefined);
    setF({ member: bioguide, allAssets: true, limit: 40, offset: 0 });
    fetchMember({ data: { bioguide } })
      .then((c) => alive && setCard(c))
      .catch(() => alive && setCard(null));
    return () => {
      alive = false;
    };
  }, [fetchMember, bioguide]);
  useEffect(() => {
    let alive = true;
    fetchTrades({ data: f })
      .then((l) => alive && setLoad(l))
      .catch(() => alive && setLoad({ page: null, unavailable: "did not load" }));
    return () => {
      alive = false;
    };
  }, [fetchTrades, f]);
  const record = congressMemberRecord.members[bioguide] ?? null;
  const persist = congressPersistenceResults as Scored;
  const page = load?.page ?? null;
  return (
    <section className="mt-3 rounded-xl border border-primary/40 bg-bg p-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="text-base font-semibold">{card ? `${card.name} (${card.party}, ${card.district})` : record ? `${record.name} (${record.party})` : "Member"}</h3>
        <button type="button" className="text-xs underline" onClick={onClose}>
          close
        </button>
      </div>
      {card === undefined && <p className="mt-2 text-sm text-muted">Loading…</p>}
      {card === null && <p className="mt-2 text-sm text-muted">No stored trade for this member.</p>}
      {card && (
        <>
          <p className="mt-2 text-sm">
            {plural(card.trades, "disclosed trade", "disclosed trades")} from {fmtDay(card.first)} to {fmtDay(card.last)} ({plural(card.buys, "buy", "buys")}, {plural(card.sells, "sale", "sales")}, {plural(card.tickers, "ticker", "tickers")}). Typically made public {ok(card.medianLag) ? `${Math.round(card.medianLag)} days` : DASH} after the trade;{" "}
            {card.late ? `${plural(card.late, "trade was", "trades were")} disclosed past the ${LEGAL_DAYS}-day limit (${fmtPct(card.lateShare, 0).replace("+", "")} of dated trades)` : `none past the ${LEGAL_DAYS}-day limit`}. {card.managedShare ? `${fmtPct(card.managedShare, 0).replace("+", "")} came from managed accounts the member says someone else runs.` : "None from a managed account the filing names."}
          </p>
          <SplitLine split={card.split} />
          <p className="mt-1 text-sm">
            <span className="font-medium">What their recent trades point to: </span>
            <MemberLeanLine recent={card.recent} asOf={card.recentAsOf} onTicker={onTicker} /> <span className="text-xs text-muted">· as of {asOfDay(card.recentAsOf)}</span>
          </p>
          <p className="mt-1 text-xs text-muted" title={card.committees.map((c) => `${c.name}${c.title ? ` (${c.title})` : ""}`).join("; ")}>
            Committees{card.seatsAsOf ? ` (list of ${fmtDay(card.seatsAsOf)})` : ""}: {card.committees.length ? card.committees.map((c) => `${c.short}${c.title && c.title !== "Member" ? ` (${c.title})` : ""}`).join(", ") : "none on file"}.
          </p>
        </>
      )}
      <p className="mt-2 text-sm">
        <span className="font-medium">Record after disclosure, 2022-2026: </span>
        {record && record.n ? (
          <>
            {plural(record.n, "priced stock buy", "priced stock buys")}; 60 sessions after each was made public (after a 0.2% cost) the middle one was <span className={tone(record.median)}>{fmtPct(record.median)}</span> against SPY, the middle half ran {fmtPct(record.q1)} to {fmtPct(record.q3)}, and {ok(record.beat) ? `${Math.round(record.beat * 100)}%` : DASH} beat SPY.
            {record.n < MIN_RECORD ? ` Too few to tell (under ${MIN_RECORD} priced trades).` : ""}
          </>
        ) : (
          "no priced stock buys in the 2022-2026 record."
        )}
      </p>
      <p className="text-xs text-muted">
        A record, not a skill: whether members who did well earlier keep doing well was tested ({congressPersistenceResults.registerId}) and the answer was {verdictWord(persist)}. So members are never ranked by this here. {persist.headline}
      </p>
      {page && page.total > 0 && (
        <>
          <h4 className="mt-3 text-sm font-medium">Full history, newest first ({fmtInt(page.total)} trades, every asset)</h4>
          <TradeList rows={page.rows} thisYear={page.thisYear} leans={page.leans} leanAsOf={page.leanAsOf} onTicker={onTicker} onOpen={onOpen} />
          <Pager f={f} setF={setF} total={page.total} shown={page.rows.length} />
        </>
      )}
    </section>
  );
}

function Pager({ f, setF, total, shown }: { f: CongressFilters; setF: (u: (c: CongressFilters) => CongressFilters) => void; total: number; shown: number }) {
  const off = f.offset ?? 0;
  const lim = f.limit ?? 60;
  if (total <= lim) return null;
  return (
    <div className="mt-2 flex items-center gap-2 text-xs">
      <button type="button" className="rounded border border-border px-2 py-1 disabled:opacity-40" disabled={off === 0} onClick={() => setF((c) => ({ ...c, offset: Math.max(0, off - lim) }))}>
        Newer
      </button>
      <span className="text-muted">
        {fmtInt(off + 1)}–{fmtInt(Math.min(total, off + shown))} of {fmtInt(total)}
      </span>
      <button type="button" className="rounded border border-border px-2 py-1 disabled:opacity-40" disabled={off + shown >= total} onClick={() => setF((c) => ({ ...c, offset: off + lim }))}>
        Older
      </button>
    </div>
  );
}

// ------------------------------------------------------------------ the summary views

type View = "latest" | "most" | "stocks" | "members" | "committees" | "sectors" | "late";
const VIEWS: Array<[View, string]> = [["latest", "Latest disclosures"], ["most", "Most bought and sold"], ["stocks", "By stock"], ["members", "By member"], ["committees", "By committee"], ["sectors", "By sector"], ["late", "Late filers"]];

function Names({ list, max = 4 }: { list: string[]; max?: number }) {
  if (!list.length) return <span className="text-muted">{DASH}</span>;
  return (
    <span title={list.join(", ")}>
      {list.slice(0, max).join(", ")}
      {list.length > max ? ` and ${list.length - max} more` : ""}
    </span>
  );
}

const rangeOf = (lo: number, hi: number, open: boolean) => (lo === hi ? money(lo) : `${money(lo)}–${money(hi)}${open ? "+" : ""}`);

/** The stock table's sortable columns (backlog, from tabs1-review:170): the value each sorts by. */
const STOCK_SORT: Record<string, { numeric: boolean; value: (r: StockSum, leans: Record<string, LeanBrief>) => SortValue }> = {
  ticker: { numeric: false, value: (r) => r.ticker },
  buys: { numeric: true, value: (r) => r.buys },
  sells: { numeric: true, value: (r) => r.sells },
  net: { numeric: true, value: (r) => r.net },
  amount: { numeric: true, value: (r) => r.buyCeil + r.sellCeil },
  newest: { numeric: false, value: (r) => r.last },
  lean: { numeric: true, value: (r, leans) => leans[r.ticker]?.score },
};

function StockTable({ rows: given, leans, asOf, onTicker }: { rows: StockSum[]; leans: Record<string, LeanBrief>; asOf: string; onTicker: (t: string) => void }) {
  const [sort, setSort] = useState<SortState>(null);
  const rows = useMemo(() => (sort && STOCK_SORT[sort.key] ? sortRows(given, (r) => STOCK_SORT[sort.key].value(r, leans), sort.dir) : given), [given, leans, sort]);
  const phone = usePhoneRows(10, rows.length, "stocks");
  if (!rows.length) return <p className="mt-2 text-sm text-muted">No disclosed stock trade in this window.</p>;
  const anyCluster = rows.some((r) => r.cluster);
  return (
    <div className="mt-2 overflow-x-auto">
      <table className="w-full min-w-[820px] text-left text-sm">
        <thead className="text-xs text-muted">
          <tr>
            <SortTh k="ticker" sort={sort} setSort={setSort}>Stock</SortTh>
            <SortTh k="buys" sort={sort} setSort={setSort} numeric align="left" title="Sort by the number of buys">Bought by</SortTh>
            <SortTh k="sells" sort={sort} setSort={setSort} numeric align="left" title="Sort by the number of sales">Sold by</SortTh>
            <SortTh k="net" sort={sort} setSort={setSort} numeric title="Members buying minus members selling">Net members</SortTh>
            <SortTh k="amount" sort={sort} setSort={setSort} numeric title="The amount ranges added up, low ends to high ends; sorted by the high ends">Amount ranges</SortTh>
            <SortTh k="newest" sort={sort} setSort={setSort}>Newest</SortTh>
            <SortTh k="lean" sort={sort} setSort={setSort} numeric align="left" title={`${LEAN_HOW} As of ${fmtDay(asOf)}. ${LEAN_BADGE.line} Sorted by the score.`}>
              What recent trades point to <LeanBadgeTag />
            </SortTh>
          </tr>
        </thead>
        <tbody>
          {rows.map((s, i) => (
            <tr key={s.ticker} className={`border-t border-border align-top ${phone.rowClass(i)}`}>
              <td className="py-1.5 pr-2">
                <button type="button" className="cell-tap font-mono font-medium underline decoration-dotted" onClick={() => onTicker(s.ticker)}>
                  {s.ticker}
                </button>
                <span className="block max-w-[14rem] text-xs text-muted">{s.asset}</span>
                {s.cluster && (
                  <span className="mt-0.5 inline-block rounded border border-border px-1 text-[11px] text-muted" title={`${s.cluster.members.length} members bought within 30 days, completed ${s.cluster.day}: ${s.cluster.members.map((m) => m.name).join(", ")}. Tested as a signal: no edge.`}>
                    {s.cluster.members.length} members within 30 days
                  </span>
                )}
              </td>
              <td className="py-1.5 pr-2 text-xs">
                <Names list={s.buyers} />
                <span className="block text-muted">{plural(s.buys, "buy", "buys")}</span>
              </td>
              <td className="py-1.5 pr-2 text-xs">
                <Names list={s.sellers} />
                <span className="block text-muted">{plural(s.sells, "sale", "sales")}</span>
              </td>
              <td className={`py-1.5 pr-2 text-right font-mono ${tone(s.net)}`}>{s.net > 0 ? `+${s.net}` : s.net}</td>
              <td className="whitespace-nowrap py-1.5 pr-2 text-right font-mono text-xs">
                {s.buys ? <span className="block text-up">{rangeOf(s.buyFloor, s.buyCeil, s.buyOpen ?? s.openCeil)} bought</span> : null}
                {s.sells ? <span className="block text-down">{rangeOf(s.sellFloor, s.sellCeil, s.sellOpen ?? s.openCeil)} sold</span> : null}
              </td>
              <td className="whitespace-nowrap py-1.5 pr-2 text-xs">{fmtDay(s.last)}</td>
              <td className="py-1.5 pr-2 text-xs">
                {leans[s.ticker] ? (
                  <span className={leanTone(leans[s.ticker])} title={`${leans[s.ticker].words}. As of ${fmtDay(asOf)}. ${LEAN_BADGE.line}`}>
                    {leans[s.ticker].short}
                  </span>
                ) : (
                  <span className="text-muted" title="No trade in it was made public in the last 90 days.">
                    nothing in 90 days
                  </span>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {phone.more}
      {anyCluster && <p className="mt-1 text-xs text-muted">"Members within 30 days": three or more members bought it with trade dates within 30 days. Tested on 2022-2026: {congressClustersResults.headline}</p>}
    </div>
  );
}

function MostView({ s, onTicker }: { s: NonNullable<CongressSummaryLoad["summary"]>; onTicker: (t: string) => void }) {
  const [w, setW] = useState(30);
  const [by, setBy] = useState<"members" | "amount">("members");
  const win = s.windows.find((x) => x.days === w) ?? s.windows[0];
  const lists = by === "members" ? win.byMembers : win.byAmount;
  const top = lists.bought[0];
  return (
    <div className="mt-3">
      <p className="text-sm">
        In the last {w} days House members made public {plural(win.trades, "stock trade", "stock trades")}.{" "}
        {top ? (by === "members" ? `The stock most members bought was ${top.ticker} (${plural(top.buyers.length, "member", "members")}).` : `The largest buying by amount range was in ${top.ticker} (${rangeOf(top.buyFloor, top.buyCeil, top.buyOpen ?? top.openCeil)}).`) : "None was a buy."} Context, not a signal: {verdictWord(congressTradesResults as Scored)} for buys, {verdictWord(congressSellsResults as Scored)} for sales.
      </p>
      <SplitLine split={win.split} />
      <div className="mt-2 flex flex-wrap gap-2 text-xs">
        {[30, 90].map((d) => (
          <button key={d} type="button" className={`rounded-full border px-2 py-0.5 ${w === d ? "border-primary bg-primary/10 text-primary" : "border-border text-muted"}`} onClick={() => setW(d)}>
            last {d} days
          </button>
        ))}
        <span className="text-muted">ranked by</span>
        {(["members", "amount"] as const).map((k) => (
          <button key={k} type="button" className={`rounded-full border px-2 py-0.5 ${by === k ? "border-primary bg-primary/10 text-primary" : "border-border text-muted"}`} onClick={() => setBy(k)}>
            {k === "members" ? "number of members" : "amount ranges added up"}
          </button>
        ))}
      </div>
      <div className="mt-2 grid gap-4 md:grid-cols-2">
        {(["bought", "sold"] as const).map((k) => (
          <div key={k}>
            <h3 className="text-sm font-medium">
              Most {k}, made public {fmtDay(win.from, s.thisYear)} to {fmtDay(s.asOf, s.thisYear)}
            </h3>
            {lists[k].length === 0 ? (
              <p className="mt-1 text-sm text-muted">None in this window.</p>
            ) : (
              <ol className="mt-1 space-y-1 text-sm">
                {lists[k].map((r, i) => {
                  const people = k === "bought" ? r.buyers : r.sellers;
                  return (
                    <li key={r.ticker}>
                      {i + 1}.{" "}
                      <button type="button" className="cell-tap font-mono underline decoration-dotted" onClick={() => onTicker(r.ticker)}>
                        {r.ticker}
                      </button>{" "}
                      <span className="text-xs text-muted">{r.asset}</span> · {plural(people.length, "member", "members")} · {k === "bought" ? rangeOf(r.buyFloor, r.buyCeil, r.buyOpen ?? r.openCeil) : rangeOf(r.sellFloor, r.sellCeil, r.sellOpen ?? r.openCeil)}
                      <span className="block text-xs text-muted">
                        <Names list={people} max={3} />
                      </span>
                    </li>
                  );
                })}
              </ol>
            )}
          </div>
        ))}
      </div>
      <p className="mt-1 text-xs text-muted">Amounts are the ranges the law asks for, added up from their low ends to their high ends ("+" when a range was open, such as "over $50M").</p>
    </div>
  );
}

function SummaryViews({ view, ticker, member, onTicker, onMember, onOpen, onCloseTicker, onCloseMember }: { view: Exclude<View, "latest">; ticker: string | null; member: string | null; onTicker: (t: string) => void; onMember: (b: string) => void; onOpen?: (symbol: string) => void; onCloseTicker: () => void; onCloseMember: () => void }) {
  const fetchSummary = useServerFn(loadCongressSummary);
  const [days, setDays] = useState(90);
  const [load, setLoad] = useState<CongressSummaryLoad | null>(null);
  const [memberQ, setMemberQ] = useState("");
  const [tickerQ, setTickerQ] = useState("");
  // tabs27: a phone starts both member tables with ten rows; a search shows every match.
  const membersPhone = usePhoneRows(10, Math.min(250, load?.summary?.members.length ?? 0), "filers");
  const latePhone = usePhoneRows(10, load?.summary?.late.rows.length ?? 0, "late filers");
  useEffect(() => {
    let alive = true;
    setLoad(null);
    fetchSummary({ data: { days } })
      .then((l) => alive && setLoad(l))
      .catch(() => alive && setLoad({ summary: null, unavailable: "did not load" }));
    return () => {
      alive = false;
    };
  }, [fetchSummary, days]);
  if (view === "stocks" && ticker) return <StockDetail ticker={ticker} onMember={onMember} onOpen={onOpen} onClose={onCloseTicker} />;
  if (view === "members" && member) return <MemberDetail bioguide={member} onTicker={onTicker} onOpen={onOpen} onClose={onCloseMember} />;
  if (!load) return <p className="mt-3 text-sm text-muted">Loading…</p>;
  if (!load.summary) return <p className="mt-3 text-sm text-muted">This view did not load ({load.unavailable}).</p>;
  const s = load.summary;
  const asOf = `as of ${fmtDay(s.asOf)}`;
  if (view === "most") return <MostView s={s} onTicker={onTicker} />;
  if (view === "stocks")
    return (
      <div className="mt-3">
        <p className="text-sm">
          {plural(s.stocks.total, "stock was", "stocks were")} traded by House members and made public in the last {days} days ({asOf}); the busiest {Math.min(80, s.stocks.total)} are below. Pick one to see every member who traded it and its price with the disclosures marked.
        </p>
        <SplitLine split={s.stocks.split} />
        <div className="mt-2 flex flex-wrap items-end gap-2">
          <form
            className="flex items-end gap-1"
            onSubmit={(e) => {
              e.preventDefault();
              if (tickerQ.trim()) onTicker(tickerQ.trim().toUpperCase());
            }}
          >
            <Field label="Any stock">
              <input className={`${sel} w-28 font-mono`} value={tickerQ} onChange={(e) => setTickerQ(e.target.value.toUpperCase())} placeholder="NVDA" />
            </Field>
            <button type="submit" className="rounded border border-border px-2 py-1 text-xs">
              Show
            </button>
          </form>
          <Field label="Made public in the last">
            <select className={sel} value={days} onChange={(e) => setDays(Number(e.target.value))}>
              {[30, 90, 180, 365, 730, 1825].map((d) => (
                <option key={d} value={d}>
                  {d} days
                </option>
              ))}
            </select>
          </Field>
        </div>
        <StockTable rows={s.stocks.rows} leans={s.leans} asOf={s.asOf} onTicker={onTicker} />
        {s.clusters.length > 0 && (
          <Fold summary={`Groups of 3 or more members buying the same stock, last 12 months (${s.clusters.length})`} hint="no edge in the 2022-2026 test" className="mt-3" inset>
            <ul className="space-y-1 text-xs">
              {s.clusters.map((c) => (
                <li key={`${c.ticker}-${c.day}`}>
                  <button type="button" className="cell-tap font-mono underline decoration-dotted" onClick={() => onTicker(c.ticker)}>
                    {c.ticker}
                  </button>
                  , completed {fmtDay(c.day)}: {c.members.map((m) => `${m.name} (${m.party})`).join(", ")}
                </li>
              ))}
            </ul>
            <p className="mt-2 text-xs text-muted">{congressClustersResults.headline} So a group is context, not an indicator.</p>
          </Fold>
        )}
      </div>
    );
  if (view === "members") {
    const q = memberQ.trim().toLowerCase();
    const list = s.members.filter((m) => !q || `${m.name} ${m.district} ${m.committees.join(" ")}`.toLowerCase().includes(q));
    return (
      <div className="mt-3">
        <p className="text-sm">
          {plural(s.members.length, "House filer", "House filers")} disclosed trades in the stored record (2022 to now), listed by how many trades they filed, not by how they did: whether a member's good record carries on was tested and it did not ({verdictWord(congressPersistenceResults as Scored)}). Pick a member for their profile and full history.
        </p>
        <SplitLine split={s.split} />
        <div className="mt-2 flex flex-wrap items-end gap-2">
          <Field label="Find a member">
            <input className={`${sel} w-56`} value={memberQ} onChange={(e) => setMemberQ(e.target.value)} placeholder="name, state, committee" />
          </Field>
        </div>
        <div className="mt-2 overflow-x-auto">
          <table className="w-full min-w-[920px] text-left text-sm">
            <thead className="text-xs text-muted">
              <tr>
                <th className="py-1 pr-2 font-normal">Member</th>
                <th className="py-1 pr-2 text-right font-normal">Trades</th>
                <th className="py-1 pr-2 text-right font-normal">Buys / sales</th>
                <th className="py-1 pr-2 text-right font-normal" title={`Median days from trade to disclosure; and how many were past the ${LEGAL_DAYS}-day limit`}>Days to disclose</th>
                <th className="py-1 pr-2 text-right font-normal" title="Trades from accounts the filing says someone else runs">Managed</th>
                <th className="py-1 pr-2 font-normal" title={`Each member's own stock trades made public in the 90 days to ${fmtDay(s.asOf)}; each stock on the side of their net dollars, largest first. ${LEAN_BADGE.line}`}>
                  What their recent trades point to
                </th>
                <th className="py-1 pr-2 font-normal">Record after disclosure (n, middle one vs SPY)</th>
              </tr>
            </thead>
            <tbody>
              {list.slice(0, 250).map((m, i) => {
                const r = m.bioguide ? congressMemberRecord.members[m.bioguide] ?? null : null;
                return (
                  <tr key={m.key} className={`border-t border-border align-top ${q ? "" : membersPhone.rowClass(i)}`}>
                    <td className="py-1.5 pr-2">
                      {m.bioguide ? (
                        <button type="button" className="text-left font-medium underline decoration-dotted" onClick={() => onMember(m.bioguide!)}>
                          {m.name}
                        </button>
                      ) : (
                        <span className="font-medium">{m.name}</span>
                      )}
                      <span className="block text-xs text-muted" title={m.committees.join("; ")}>
                        {m.party} · {m.district}
                        {m.committees.length ? ` · ${m.committees.slice(0, 2).join(", ")}${m.committees.length > 2 ? "…" : ""}` : ""}
                      </span>
                    </td>
                    <td className="py-1.5 pr-2 text-right font-mono">{fmtInt(m.trades)}</td>
                    <td className="py-1.5 pr-2 text-right font-mono">
                      {fmtInt(m.buys)} / {fmtInt(m.sells)}
                    </td>
                    <td className="py-1.5 pr-2 text-right font-mono text-xs">
                      {ok(m.medianLag) ? Math.round(m.medianLag) : DASH}
                      {m.late ? <span className="block text-muted">{fmtInt(m.late)} late</span> : null}
                    </td>
                    <td className="py-1.5 pr-2 text-right font-mono text-xs">{m.managed ? `${Math.round((m.managed / m.trades) * 100)}%` : DASH}</td>
                    <td className="max-w-[18rem] py-1.5 pr-2 text-xs">{m.recent ? <MemberLeanLine recent={m.recent} asOf={s.asOf} onTicker={onTicker} /> : <span className="text-muted" title="No stock trade of theirs was made public in the last 90 days.">nothing in 90 days</span>}</td>
                    <td className="py-1.5 pr-2 text-xs">
                      {r && r.n ? (
                        <>
                          n {r.n} · <span className={tone(r.median)}>{fmtPct(r.median)}</span> · {fmtPct(r.q1)} to {fmtPct(r.q3)}
                          {r.n < MIN_RECORD ? <span className="block text-muted">too few to tell</span> : null}
                        </>
                      ) : (
                        <span className="text-muted">{DASH}</span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {q ? null : membersPhone.more}
        </div>
        <p className="mt-1 text-xs text-muted">Record = 2022-2026 disclosed stock buys, from the first close after each was made public to 60 sessions later, against SPY, after a 0.2% cost. A record is not skill: {congressPersistenceResults.headline}</p>
      </div>
    );
  }
  if (view === "late") {
    return (
      <div className="mt-3">
        <p className="text-sm">
          {plural(s.late.trades, "trade was", "trades were")} made public more than {LEGAL_DAYS} days after the trade ({s.late.dated ? fmtPct(s.late.trades / s.late.dated, 1).replace("+", "") : DASH} of trades with a trade date), by {plural(s.late.members, "filer", "filers")}. The STOCK Act's outer limit is {LEGAL_DAYS} days from the trade. Public record; no comment.
        </p>
        <div className="mt-2 overflow-x-auto">
          <table className="w-full min-w-[560px] text-left text-sm">
            <thead className="text-xs text-muted">
              <tr>
                <th className="py-1 pr-2 font-normal">Member</th>
                <th className="py-1 pr-2 text-right font-normal">Late trades</th>
                <th className="py-1 pr-2 text-right font-normal">Of all trades</th>
                <th className="py-1 pr-2 text-right font-normal">Days past the limit (middle, most)</th>
                <th className="py-1 pr-2 font-normal">Newest late one made public</th>
              </tr>
            </thead>
            <tbody>
              {s.late.rows.map((r, i) => (
                <tr key={r.key} className={`border-t border-border align-top ${latePhone.rowClass(i)}`}>
                  <td className="py-1.5 pr-2">
                    {r.bioguide ? (
                      <button type="button" className="text-left underline decoration-dotted" onClick={() => onMember(r.bioguide!)}>
                        {r.name}
                      </button>
                    ) : (
                      r.name
                    )}{" "}
                    <span className="text-xs text-muted">
                      ({r.party}, {r.district})
                    </span>
                  </td>
                  <td className="py-1.5 pr-2 text-right font-mono">{fmtInt(r.late)}</td>
                  <td className="py-1.5 pr-2 text-right font-mono">{fmtInt(r.trades)}</td>
                  <td className="py-1.5 pr-2 text-right font-mono text-xs">
                    {ok(r.medianLate) ? Math.round(r.medianLate) : DASH}, {fmtInt(r.maxLate)}
                  </td>
                  <td className="py-1.5 pr-2 text-xs">{fmtDay(r.newest, s.thisYear)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {latePhone.more}
        </div>
        <p className="mt-1 text-xs text-muted">Days late = the disclosure date minus the trade date, less {LEGAL_DAYS}. The law's other clock (30 days from when the member learned of a trade) is not checked here, so a spouse's trade reported on time from notice can show as late.</p>
      </div>
    );
  }
  const groups = view === "committees" ? s.committees : s.sectors;
  const overlapTotal = s.committees.reduce((a, g) => a + g.overlap, 0);
  return (
    <div className="mt-3">
      <p className="text-sm">
        {view === "committees"
          ? `Trades by the full committees members sat on at the trade date (a trade counts once per committee). "In its industries" counts the trades in stocks the site's own map puts under that committee: ${fmtInt(overlapTotal)} in all. Such overlap was tested and showed no edge.`
          : "Trades by the stock's sector (the site's listing file; rows with no ticker sit under “No sector on file”)."}{" "}
        <span className="text-xs text-muted">{asOf}.</span>
      </p>
      <div className="mt-2 overflow-x-auto">
        <table className="w-full min-w-[600px] text-left text-sm">
          <thead className="text-xs text-muted">
            <tr>
              <th className="py-1 pr-2 font-normal">{view === "committees" ? "Committee" : "Sector"}</th>
              <th className="py-1 pr-2 text-right font-normal">Trades</th>
              <th className="py-1 pr-2 text-right font-normal">Buys / sales</th>
              <th className="py-1 pr-2 text-right font-normal">Members</th>
              {view === "committees" && (
                <th className="py-1 pr-2 text-right font-normal" title="Trades in stocks the site's map puts under this committee (committee overlap)">
                  In its industries
                </th>
              )}
              <th className="py-1 pr-2 font-normal">Most traded</th>
            </tr>
          </thead>
          <tbody>
            {groups.map((g) => (
              <tr key={g.key} className="border-t border-border align-top">
                <td className="py-1.5 pr-2" title={g.name}>
                  {view === "committees" ? committeeShort(g.key, g.name) : g.name}
                </td>
                <td className="py-1.5 pr-2 text-right font-mono">{fmtInt(g.trades)}</td>
                <td className="py-1.5 pr-2 text-right font-mono">
                  {fmtInt(g.buys)} / {fmtInt(g.sells)}
                </td>
                <td className="py-1.5 pr-2 text-right font-mono">{g.members}</td>
                {view === "committees" && <td className="py-1.5 pr-2 text-right font-mono">{g.overlap ? fmtInt(g.overlap) : DASH}</td>}
                <td className="py-1.5 pr-2 text-xs">
                  {g.top.map((t, i) => (
                    <span key={t.ticker}>
                      {i ? ", " : ""}
                      <button type="button" className="cell-tap font-mono underline decoration-dotted" onClick={() => onTicker(t.ticker)}>
                        {t.ticker}
                      </button>{" "}
                      ×{t.n}
                    </span>
                  ))}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ the tab

/** The Markets tab: the plain answer first, then the views, the folded filters, the method and the law. */
export function CongressTradesTab({ onOpen }: { onOpen?: (symbol: string) => void }) {
  const fetchTrades = useServerFn(loadCongressTrades);
  const fetchForward = useServerFn(loadCongressForward);
  const [view, setView] = useState<View>("latest");
  const [f, setF] = useState<CongressFilters>({ limit: 40, offset: 0 });
  const [load, setLoad] = useState<CongressLoad | null>(null);
  const [member, setMember] = useState<string | null>(null);
  const [ticker, setTicker] = useState<string | null>(null);
  const [fwd, setFwd] = useState<Awaited<ReturnType<typeof fetchForward>> | undefined>(undefined);
  useEffect(() => {
    let alive = true;
    fetchTrades({ data: f })
      .then((l) => alive && setLoad(l))
      .catch(() => alive && setLoad({ page: null, unavailable: "did not load" }));
    return () => {
      alive = false;
    };
  }, [fetchTrades, f]);
  useEffect(() => {
    fetchForward()
      .then(setFwd)
      .catch(() => setFwd(null));
  }, [fetchForward]);
  const page = load?.page ?? null;
  const set = (patch: Partial<CongressFilters>) => setF((cur) => ({ ...cur, ...patch, offset: 0 }));
  const showTicker = (t: string) => {
    setTicker(t.toUpperCase());
    setView("stocks");
  };
  const showMember = (b: string) => {
    setMember(b);
    setView("members");
  };
  const c = page?.meta.counts;
  const rec = page?.meta.record ?? null;
  const tot = page?.meta.total ?? null;
  const opts: Opts = { members: page?.members ?? [], committees: page?.committees ?? [] };
  return (
    <section className="rounded-xl border border-border bg-surface p-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-lg font-semibold">Politicians' trades</h2>
        <Pill tone={anyPassed ? "accent" : "muted"}>{anyPassed ? "A test passed in part: see the Tests tab" : "Tested: no edge found so far"}</Pill>
      </div>
      <div className="mt-2">
        <LeadBlock />
      </div>
      <LeanBlock committees={opts.committees} onTicker={showTicker} />
      <p className="mt-2 text-sm text-muted">
        {tot && tot.rows
          ? `Every trade House members disclosed from ${fmtDay(tot.from)} to ${fmtDay(tot.to)}: ${fmtInt(tot.rows)} rows (${fmtInt(tot.buys)} buys, ${fmtInt(tot.sales)} sales), with who chose each trade, the committees the member sat on at the trade date, how long it took to be made public, and how the stock moved since. `
          : "Every trade House members disclosed in their Periodic Transaction Reports, with who chose it, the committees at the trade date, how long it took to be made public, and how the stock moved since. "}
        House only: the Senate waits for the owner's decision.
      </p>

      <div className="sticky top-[var(--desk-head,56px)] z-10 -mx-1 mt-3 flex flex-wrap gap-1 bg-surface/95 px-1 py-1 backdrop-blur" role="tablist" aria-label="Views">
        {VIEWS.map(([k, label]) => (
          <button
            key={k}
            type="button"
            role="tab"
            aria-selected={view === k}
            className={`rounded-full border px-3 py-1 text-xs ${view === k ? "border-primary bg-primary/10 text-primary" : "border-border text-muted"}`}
            onClick={() => {
              setView(k);
              if (k === "stocks") setTicker(null);
              if (k === "members") setMember(null);
            }}
          >
            {label}
          </button>
        ))}
      </div>

      {view !== "latest" && <SummaryViews view={view} ticker={ticker} member={member} onTicker={showTicker} onMember={showMember} onOpen={onOpen} onCloseTicker={() => setTicker(null)} onCloseMember={() => setMember(null)} />}

      {view === "latest" && (
        <>
          <FilterFold f={f} set={set} opts={opts} />
          {!load && <p className="mt-3 text-sm text-muted">Loading the disclosures…</p>}
          {load?.unavailable && <p className="mt-3 text-sm text-muted">The disclosures did not load ({load.unavailable}).</p>}
          {page && (
            <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
              <p className="text-sm">
                {page.total === 0
                  ? c && c.rows === 0 && !rec
                    ? "No report has been read yet: the collector reads the House index once a day and at most six new reports a run, newest first."
                    : "No disclosed trade matches these filters."
                  : `${plural(page.total, "trade matches", "trades match")}, newest disclosure first.`}
              </p>
              <AssetSwitch f={f} set={set} hidden={page.hidden} />
            </div>
          )}
          {page && page.total > 0 && (
            <>
              <SplitLine split={page.split} />
              <TradeList rows={page.rows} thisYear={page.thisYear} leans={page.leans} leanAsOf={page.leanAsOf} onMember={showMember} onTicker={showTicker} onOpen={onOpen} />
              <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                <Pager f={f} setF={setF} total={page.total} shown={page.rows.length} />
                <CsvButton rows={page.rows} />
              </div>
            </>
          )}
        </>
      )}

      {page && page.scanned.length > 0 && (
        <Fold summary={`Scanned paper filings, not read (${fmtInt((c?.scanned ?? 0) + (rec?.scanned ?? 0)) || page.scanned.length})`} hint="a scan has no text; open the PDF to read it" className="mt-3" inset>
          <ul className="space-y-1 text-xs">
            {page.scanned.map((s) => (
              <li key={s.docId}>
                {s.member} ({s.state}), made public {fmtDay(s.disclosed)}:{" "}
                <a className="underline" href={s.pdf} target="_blank" rel="noreferrer noopener">
                  report {s.docId}
                </a>
                {s.status !== "scanned" ? ` (${s.status})` : ""}
              </li>
            ))}
          </ul>
          <p className="mt-1 text-xs text-muted">The newest 40 shown.</p>
        </Fold>
      )}

      <Fold summary="The tests in full" hint="what was tested, how, and what came out" className="mt-3" inset>
        <div className="space-y-2 text-xs text-muted">
          <p>Each test was written down in the register before any result was computed; the rules cannot be changed after seeing the answer. All use the first close after the disclosure (what a reader could have known), a 0.2% round-trip cost and SPY over the same sessions.</p>
          {TESTS.map((t) => (
            <p key={t.id}>
              <span className="text-fg">{t.name}</span> ({t.id}): <span className="text-fg">{verdictWord(t.r)}</span>. {t.r.headline}
            </p>
          ))}
          <p>
            The self-directed test kept the buys whose owner is the member, the spouse or both and whose filing does not say someone else runs the account; it also checked the buys with committee overlap, and used the managed-account buys as a placebo. Neither part passed, so who chose a trade is shown as a fact, not as an indicator.
          </p>
          <p>
            Forward record (register 2026-12-07-congress-trades-forward): every disclosed stock buy in a report first read from 2026-12-08, entered at the first close after the site stored it, graded against SPY 60 sessions later.{" "}
            {fwd ? `${fmtInt(fwd.events)} events so far, ${fmtInt(fwd.entered)} entered, ${fmtInt(fwd.graded)} graded${ok(fwd.meanExcess) ? `, mean ${fmtPct(fwd.meanExcess)} against SPY` : ""}.` : fwd === null ? "Not available here." : "Loading…"}
          </p>
        </div>
      </Fold>

      <SenateTrades />

      <Fold summary="How this is built, and the law" hint="sources, who chose, counts" className="mt-3" inset>
        <div className="space-y-2 text-xs text-muted">
          <p className="text-fg">{LAW_LINE} The CSV button is for your own use only.</p>
          <p>{SENATE_LINE}</p>
          <p>
            Source: the House Clerk's financial-disclosure index (disclosures-clerk.house.gov) and each Periodic Transaction Report PDF, read once and kept. The 2022-2026 record the tests were scored on ships with the site{rec ? ` (${fmtInt(rec.reports)} reports, ${fmtInt(rec.rows)} rows, made public ${fmtDay(rec.from)} to ${fmtDay(rec.to)}; its stored prices use closes up to ${fmtDay(rec.pricesTo)})` : ""}; newer reports are read by the
            collector once a day, at most six a run, and a report already in the record is never asked for again. E-filed reports are text and are parsed here; paper filings are scans and are listed above with their links, unread. Members, parties and committee seats: the public-domain congress-legislators project; a trade is shown with the seats stored on or before its
            trade date, and for 2022-2024 with that Congress's mid-term list (marked on hover). Prices at the trade date and at the first close after the disclosure, for the stock and SPY, are stored closes; the price now is live.
          </p>
          <p>
            Who chose the trade: the report's owner field (blank = the member, SP = spouse, JT = joint, DC = dependent child), and "managed account (member did not choose)" when the filing's own words say someone else runs the account ("independent professionally managed account", "Advisor Discretion Account", "Select UMA",
            "all investment decisions ... are delegated", "our broker purchased ..."). An account named after an asset manager with no such words keeps its owner label. Hover a row's label for the words that decided it.
          </p>
          {c && (
            <p>
              Collector: reports listed {fmtInt(c.reports)}; read {fmtInt(c.read)} (text {fmtInt(c.text)}, scanned {fmtInt(c.scanned)}, unreadable {fmtInt(c.unreadable)}, missing {fmtInt(c.missing)}); waiting {fmtInt(c.pending)}. Rows it stored {fmtInt(c.rows)}. Index last read {page?.meta.indexRead ? fmtDay(page.meta.indexRead) : DASH}; members last read {page?.meta.membersRead ? fmtDay(page.meta.membersRead) : DASH}.
              {Object.keys(page?.meta.refusal ?? {}).length ? ` Paused today after a refusal: ${Object.keys(page!.meta.refusal).join(", ")}.` : ""}
            </p>
          )}
          <p>
            A member is matched by name, state and district against the legislators file; an unmatched filer is shown by the name on the report, never guessed. A ticker comes from the report's own "(TICKER)"; an asset without one is matched to the site's listing file only on its exact name, else shown with no ticker (hidden under "Stocks only"). Amounts are the
            ranges the law asks for, not exact sums. Committee names are shortened (hover for the full name). "Past the {LEGAL_DAYS}-day limit" = made public more than {LEGAL_DAYS} days after the trade.
          </p>
          <p className="text-fg">The committee-to-sector map (the site's own, not an official list):</p>
          <ul className="list-disc space-y-0.5 pl-4">
            {JURISDICTION.map((r) => (
              <li key={r.code}>
                <span className="text-fg">{r.name}</span> ({r.code}): {r.broad ? "broad, never flagged" : r.tags.length ? r.tags.join(", ") : "no sector"}. {r.why}
              </li>
            ))}
          </ul>
          <p>Published research is mixed: early studies found excess returns, later ones on STOCK Act-era disclosures mostly did not.</p>
          <p>Not advice. Nothing here is used by buying windows, picks or any score.</p>
        </div>
      </Fold>
    </section>
  );
}

/** Today: the five newest disclosed buys, linking to the tab. */
export function CongressToday({ onGo }: { onGo: () => void }) {
  const fetchTrades = useServerFn(loadCongressTrades);
  const [load, setLoad] = useState<CongressLoad | null>(null);
  useEffect(() => {
    let alive = true;
    fetchTrades({ data: { buysOnly: true, limit: 5 } })
      .then((l) => alive && setLoad(l))
      .catch(() => alive && setLoad(null));
    return () => {
      alive = false;
    };
  }, [fetchTrades]);
  const rows = load?.page?.rows ?? [];
  if (!rows.length) return null;
  const year = load?.page?.thisYear ?? null;
  return (
    <section className="rounded-xl border border-border bg-surface p-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-sm font-medium">Politicians' newest disclosed buys</h2>
        <button type="button" className="text-xs underline" onClick={onGo}>
          All politicians' trades
        </button>
      </div>
      <p className="mt-1 text-xs text-muted">{LEAD_LINE}</p>
      <ul className="mt-2 space-y-1 text-sm">
        {rows.map((v) => (
          <li key={v.key}>
            <span className="font-mono">{v.ticker ?? DASH}</span> · {v.member} ({v.party}, {v.state}) · {amountShort(v.amount)} · made public {fmtDay(v.disclosed, year)}
            {ok(v.lagDays) ? `, ${v.lagDays} days after the trade` : ""} · <span className="text-xs text-muted">{WHO_LABEL[v.who]}</span>
            {v.overlap ? <span className="ml-1 rounded border border-primary px-1 text-[11px] text-primary">committee overlap</span> : null}
          </li>
        ))}
      </ul>
      <p className="mt-1 text-xs text-muted">Context only: {shortLabel()}.</p>
    </section>
  );
}

/** The stock page's Politicians panel: who bought and sold, a group if any, and every disclosed House trade in it. */
export function CongressLine({ symbol }: { symbol: string }) {
  const fetchTrades = useServerFn(loadCongressTrades);
  const fetchActivity = useServerFn(loadCongressActivity);
  const [load, setLoad] = useState<{ symbol: string; l: CongressLoad | null; a: StockActivity | null } | null>(null);
  const [all, setAll] = useState(false);
  useEffect(() => {
    let alive = true;
    Promise.all([fetchTrades({ data: { ticker: symbol, limit: 100, panel: true } }).catch(() => null), fetchActivity({ data: { symbols: [symbol] } }).catch(() => null)]).then(([l, a]) => alive && setLoad({ symbol, l, a: a?.[symbol.toUpperCase()] ?? null }));
    return () => {
      alive = false;
    };
  }, [fetchTrades, fetchActivity, symbol]);
  const page = load?.symbol === symbol ? load.l?.page : null;
  if (!page) return null;
  const a = load?.a ?? null;
  const line = a ? activityLine(a) : null;
  const shown = all ? page.rows : page.rows.slice(0, 6);
  return (
    <section className="rounded-xl border border-border bg-surface p-4">
      <h2 className="text-sm font-medium">Politicians</h2>
      {page.total === 0 ? (
        <p className="mt-1 text-sm text-muted">No House member disclosed a trade in {symbol} in the stored record (2022 to now).</p>
      ) : (
        <>
          <p className="mt-1 text-sm">
            {line ?? `No member bought or sold ${symbol} in the last 90 days`} <span className="text-muted">({shortLabel()}).</span>
            {a?.cluster ? <span className="ml-1 text-xs text-muted">Three or more members bought it within 30 days: tested on 2022-2026, groups like this had no edge.</span> : null}
          </p>
          <p className="text-sm">
            {page.leans[symbol.toUpperCase()] ? <LeanField lean={page.leans[symbol.toUpperCase()]} asOf={page.leanAsOf} /> : <span className="text-xs text-muted">Members' recent trades: none in {symbol} was made public in the last 90 days (as of {asOfDay(page.leanAsOf)}).</span>}
          </p>
          <p className="text-xs text-muted">
            {plural(page.total, "disclosed trade", "disclosed trades")} in {symbol} since 2022 ({page.rows.filter((r) => r.tx === "buy").length} buys and {page.rows.filter((r) => isSell(r.tx)).length} sales among the newest {page.rows.length}).
          </p>
          <SplitLine split={page.split} />
          <TradeList rows={shown} thisYear={page.thisYear} />
          {page.rows.length > 6 && (
            <button type="button" className="mt-1 text-xs underline" onClick={() => setAll((x) => !x)}>
              {all ? "Show fewer" : `Show all ${page.rows.length}`}
            </button>
          )}
          {page.total > page.rows.length && <p className="text-xs text-muted">and {fmtInt(page.total - page.rows.length)} older on the Politicians' trades tab.</p>}
        </>
      )}
      <p className="mt-1 text-xs text-muted">{LEAD_LINE} House only.</p>
    </section>
  );
}

// ------------------------------------------------------------------ the chip on stock rows

type Got = StockActivity | null;
const cache = new Map<string, { at: number; got: Got }>();
const waiting = new Map<string, Array<(g: Got) => void>>();
let timer: ReturnType<typeof setTimeout> | null = null;

function ask(symbol: string, fetchActivity: (o: { data: { symbols: string[] } }) => Promise<Record<string, StockActivity | null>>, done: (g: Got) => void) {
  const hit = cache.get(symbol);
  if (hit && Date.now() - hit.at < 600_000) return done(hit.got);
  waiting.set(symbol, [...(waiting.get(symbol) ?? []), done]);
  if (timer) return;
  timer = setTimeout(() => {
    timer = null;
    const batch = new Map(waiting);
    waiting.clear();
    const symbols = [...batch.keys()];
    fetchActivity({ data: { symbols } })
      .then((res) =>
        symbols.forEach((s) => {
          const got = res?.[s] ?? null;
          cache.set(s, { at: Date.now(), got });
          batch.get(s)?.forEach((f) => f(got));
        }),
      )
      .catch(() => symbols.forEach((s) => batch.get(s)?.forEach((f) => f(null))));
  }, 80);
}

/** "3 members bought in the last 90 days, 1 sold" when members traded the stock; nothing otherwise. Context only. */
export function CongressChip({ symbol, className = "" }: { symbol: string; className?: string }) {
  const fetchActivity = useServerFn(loadCongressActivity);
  const sym = symbol.toUpperCase();
  const [got, setGot] = useState<Got>(() => cache.get(sym)?.got ?? null);
  useEffect(() => {
    let alive = true;
    ask(sym, fetchActivity, (g) => alive && setGot(g));
    return () => {
      alive = false;
    };
  }, [fetchActivity, sym]);
  const line = got ? activityLine(got) : null;
  if (!got || !line) return null;
  const title = `${line} (${shortLabel()}). Newest: ${got.newest ? `${got.newest.member} (${got.newest.party}), ${TX_WORD[got.newest.tx] ?? got.newest.tx} ${got.newest.amount}, disclosed ${got.newest.disclosed}${got.newest.overlap ? ", committee overlap" : ""}` : DASH}. House only.`;
  return (
    <span className={`inline-flex items-center rounded border border-border px-1.5 py-0.5 text-[11px] text-muted ${className}`} title={title} aria-label={title}>
      Politicians: {got.buyers ? `${got.buyers} bought` : ""}
      {got.buyers && got.sellers ? ", " : ""}
      {got.sellers ? `${got.sellers} sold` : ""} (90 days · untested)
    </span>
  );
}
