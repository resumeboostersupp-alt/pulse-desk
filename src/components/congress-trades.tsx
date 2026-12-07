// Politicians' trades (House): the Markets tab, the Today card, the stock page's Politicians panel and the chip on
// stock rows. Every row is a disclosed fact. Nothing here is a signal: the registered history test did not pass, and
// the four later tests (clusters, fast filers, sells, members' records) did not either; only a PASSED part could be
// called an indicator, and even then buying windows, picks and scores do not read these rows. Non-commercial
// (5 U.S.C. 13107(c)): the CSV is for the reader's own use and carries the law line.
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { useServerFn } from "@tanstack/react-start";
import { Pill } from "@/components/ui/pill";
import { Fold } from "@/components/ui/fold";
import { AnswerLine } from "@/components/ui/answer-line";
import {
  loadCongressActivity,
  loadCongressForward,
  loadCongressSummary,
  loadCongressTrades,
  type CongressFilters,
  type CongressLoad,
  type CongressSummaryLoad,
  type StockActivity,
  type StockSum,
  type TradeView,
} from "@/lib/congress-trades.functions";
import { LAW_LINE, SENATE_LINE, UNTESTED_LINE, changeSince } from "@/lib/congress-trades";
import { FAST_DAYS, LEAD_LINE, MIN_RECORD, activityLine, quantile, recordLine, median, toCsv } from "@/lib/congress-signals";
import { JURISDICTION } from "@/lib/congress-committees";
import { congressTradesResults } from "@/lib/congress-trades-results";
import { congressClustersResults, congressFastFilersResults, congressMemberRecord, congressPersistenceResults, congressSellsResults } from "@/lib/congress-signals-results";
import { useLivePrices, type LivePrice } from "@/lib/use-live-prices";

const DASH = "–";
const ok = (x: number | null | undefined): x is number => typeof x === "number" && Number.isFinite(x);
const pct = (x: number | null | undefined) => (ok(x) ? `${x >= 0 ? "+" : ""}${(x * 100).toFixed(1)}%` : DASH);
const tone = (x: number | null | undefined) => (ok(x) ? (x > 0 ? "text-up" : x < 0 ? "text-down" : "") : "text-muted");
const day = (iso: string | null | undefined) => (iso && /^\d{4}-\d{2}-\d{2}/.test(iso) ? new Date(`${iso.slice(0, 10)}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" }) : DASH);
const clock = (ms: number | null | undefined) => (ok(ms) ? new Date(ms).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" }) : DASH);
const money = (n: number) => (n >= 1_000_000 ? `$${(n / 1_000_000).toFixed(1)}M` : n >= 1_000 ? `$${Math.round(n / 1_000)}k` : `$${n}`);
const TX_WORD: Record<string, string> = { buy: "Buy", sell: "Sale", "partial sale": "Partial sale", exchange: "Exchange" };
const OWNER_WORD: Record<string, string> = { self: "", spouse: "spouse", joint: "joint", dependent: "child" };
const isSell = (tx: string) => tx === "sell" || tx === "partial sale";
const isFast = (v: TradeView) => ok(v.lagDays) && v.lagDays >= 0 && v.lagDays <= FAST_DAYS;

type Scored = { status?: string; verdict?: string; headline?: string };
const TESTS: Array<{ id: string; name: string; r: Scored }> = [
  { id: "2026-12-07-congress-trades-history", name: "Copying disclosed buys", r: congressTradesResults as Scored },
  { id: congressClustersResults.registerId, name: "3 or more members buying the same stock within 30 days", r: congressClustersResults as Scored },
  { id: congressFastFilersResults.registerId, name: `Buys disclosed within ${FAST_DAYS} days of the trade`, r: congressFastFilersResults as Scored },
  { id: congressSellsResults.registerId, name: "Disclosed sales as a warning", r: congressSellsResults as Scored },
  { id: congressPersistenceResults.registerId, name: "Members who did well before doing well again", r: congressPersistenceResults as Scored },
];
const verdictWord = (r: Scored) => (r.status !== "scored" ? "not yet scored" : /^too few/i.test(r.headline ?? "") ? "too few to tell" : r.verdict === "did not pass" ? "no edge" : r.verdict === "passed" ? "passed" : "passed in part");
const anyPassed = TESTS.some((t) => t.r.status === "scored" && t.r.verdict !== "did not pass");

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

/** The plain first block: what the data shows and how far to trust it, in the shared answer line. */
function LeadBlock({ compact = false, asOf = null }: { compact?: boolean; asOf?: string | null }) {
  const trust = anyPassed ? "passed" : TESTS.some((t) => t.r.status === "scored") ? "no edge" : "untested";
  return (
    <div>
      <AnswerLine
        trust={trust}
        sentence={LEAD_LINE}
        source="House Clerk, Periodic Transaction Reports"
        asOf={asOf}
        extra={
          compact
            ? undefined
            : anyPassed
              ? "Only a test that passed may be read as an indicator; see the Tests tab. Nothing here feeds picks, buying windows or scores."
              : "None of these tests passed, so nothing on this tab is an indicator: it is the public record, shown as context. Nothing here feeds picks, buying windows or scores. Not advice."
        }
      />
      {!compact && (
        <Fold summary="How each test came out" hint={`${TESTS.length} registered tests`} className="mt-2" inset>
          <ul className="space-y-1 text-xs text-muted">
            {TESTS.map((t) => (
              <li key={t.id} title={`${t.r.headline ?? ""} (register ${t.id})`}>
                <span className={verdictWord(t.r) === "passed" ? "text-up" : "text-fg"}>{t.name}:</span> {verdictWord(t.r)}
              </li>
            ))}
          </ul>
        </Fold>
      )}
    </div>
  );
}

function SeatChips({ v }: { v: TradeView }) {
  const shown = v.seats.filter((s) => s.code.length === 4 || s.overlap);
  if (!v.bioguide) return <span className="text-xs text-muted">member not matched: committees not shown</span>;
  if (!v.seatsAsOf) return <span className="text-xs text-muted">no stored committee list for this date</span>;
  return (
    <span className="flex flex-wrap gap-1">
      {shown.map((s) => (
        <span
          key={s.code}
          className={`rounded border px-1.5 py-0.5 text-[11px] ${s.overlap ? "border-primary bg-primary/10 font-medium text-primary" : "border-border text-muted"}`}
          title={`${s.name}${s.title ? ` (${s.title})` : ""}${s.overlap ? ": the site's map puts this stock's sector under this committee" : s.broad ? ": broad jurisdiction, never flagged" : ""}. Seats as of ${v.seatsAsOf}${v.seatsExact ? "" : " (the earliest stored list; earlier changes are not tracked)"}.`}
        >
          {s.overlap ? "overlap: " : ""}
          {s.name.replace(/^(House|Joint)\s+/, "")}
          {s.lead ? ` · ${s.title}` : ""}
        </span>
      ))}
      {!shown.length && <span className="text-xs text-muted">no committee seats</span>}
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

function MoveCell({ label, change, vs, title }: { label: string; change: number | null; vs: number | null; title: string }) {
  return (
    <span className="block" title={title}>
      <span className="text-muted">{label} </span>
      <span className={tone(change)}>{pct(change)}</span>
      <span className="text-muted"> · vs SPY </span>
      <span className={tone(vs)}>{pct(vs)}</span>
    </span>
  );
}

function priceNote(live: LivePrice | null) {
  return live ? `$${live.price.toFixed(2)} as of ${clock(live.asOf)} (${live.source === "stream" ? "live stream" : "price feed"})` : "no live price";
}

function MemberName({ v, onMember }: { v: TradeView; onMember: (b: string) => void }) {
  return v.bioguide ? (
    <button type="button" className="text-left font-medium underline decoration-dotted" onClick={() => onMember(v.bioguide!)}>
      {v.member}
    </button>
  ) : (
    <span className="font-medium">{v.member}</span>
  );
}

function TickerName({ v, onOpen }: { v: TradeView; onOpen?: (symbol: string) => void }) {
  return v.ticker ? (
    <button type="button" className="font-mono font-medium underline decoration-dotted" onClick={() => onOpen?.(v.ticker!)}>
      {v.ticker}
    </button>
  ) : (
    <span className="font-mono text-muted">{DASH}</span>
  );
}

const TRADE_TITLE = "From the close on the trade date. The trade was not public then, so no reader could have caught this move.";
const PUBLIC_TITLE = (v: TradeView) => `From the first close after the disclosure${v.pxDisclosedDay ? ` (${v.pxDisclosedDay})` : ""}: what a reader could have caught. No cost taken off.`;

function Row({ v, live, spy, onMember, onOpen, showPrices }: { v: TradeView; live: LivePrice | null; spy: LivePrice | null; onMember: (b: string) => void; onOpen?: (symbol: string) => void; showPrices: boolean }) {
  const m = moves(v, live, spy);
  return (
    <tr className="border-t border-border align-top">
      <td className="py-1.5 pr-2">
        <MemberName v={v} onMember={onMember} />
        <span className="block text-xs text-muted">
          {v.party} · {v.district} · House{v.owner !== "self" ? ` · ${OWNER_WORD[v.owner] ?? v.owner}` : ""}
          {v.leadership ? ` · ${v.leadership}` : ""}
        </span>
        <span className="mt-1 block">
          <SeatChips v={v} />
        </span>
      </td>
      <td className="py-1.5 pr-2">
        <TickerName v={v} onOpen={onOpen} />
        <span className="block max-w-[16rem] text-xs text-muted">
          {v.asset}
          {v.assetType !== "stock" ? ` (${v.assetType})` : ""}
          {v.tickerFrom === "name" ? " · ticker matched by exact name" : ""}
        </span>
        {v.description && <span className="block max-w-[16rem] text-xs text-muted">“{v.description}”</span>}
      </td>
      <td className="py-1.5 pr-2">
        <span className={v.tx === "buy" ? "font-medium text-up" : v.tx === "exchange" ? "" : "font-medium text-down"}>{TX_WORD[v.tx] ?? v.tx}</span>
        <span className="block whitespace-nowrap text-xs text-muted">{v.amount}</span>
      </td>
      <td className="whitespace-nowrap py-1.5 pr-2 text-xs">
        traded {day(v.txDate)}
        <span className="block">disclosed {day(v.disclosed)}</span>
        <span className="block text-muted">
          {ok(v.lagDays) ? `${v.lagDays} days late` : DASH}
          {isFast(v) ? " · fast" : ""}
        </span>
      </td>
      {showPrices && (
        <td className="whitespace-nowrap py-1.5 pr-2 font-mono text-xs" title={priceNote(live)}>
          <span className="block">{ok(m.now) ? `$${m.now.toFixed(2)}` : DASH}</span>
          <MoveCell label="since the trade, which you could not have known" change={m.sinceTrade} vs={m.vsTrade} title={TRADE_TITLE} />
          <MoveCell label="since it was made public" change={m.sinceDisclosed} vs={m.vsDisclosed} title={PUBLIC_TITLE(v)} />
        </td>
      )}
      <td className="py-1.5 text-xs">
        <a className="underline" href={v.pdf} target="_blank" rel="noreferrer noopener">
          report
        </a>
      </td>
    </tr>
  );
}

/** The phone layout: one card per trade. */
function Card({ v, live, spy, onMember, onOpen, showPrices }: { v: TradeView; live: LivePrice | null; spy: LivePrice | null; onMember: (b: string) => void; onOpen?: (symbol: string) => void; showPrices: boolean }) {
  const m = moves(v, live, spy);
  return (
    <li className="rounded-lg border border-border bg-bg p-3 text-sm">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <span>
          <span className={v.tx === "buy" ? "font-medium text-up" : v.tx === "exchange" ? "font-medium" : "font-medium text-down"}>{TX_WORD[v.tx] ?? v.tx}</span> <TickerName v={v} onOpen={onOpen} />
        </span>
        <span className="text-xs text-muted">{v.amount}</span>
      </div>
      <p className="text-xs text-muted">
        {v.asset}
        {v.assetType !== "stock" ? ` (${v.assetType})` : ""}
      </p>
      <p className="mt-1">
        <MemberName v={v} onMember={onMember} />{" "}
        <span className="text-xs text-muted">
          {v.party} · {v.district}
          {v.owner !== "self" ? ` · ${OWNER_WORD[v.owner] ?? v.owner}` : ""}
          {v.leadership ? ` · ${v.leadership}` : ""}
        </span>
      </p>
      <p className="text-xs">
        traded {day(v.txDate)} · disclosed {day(v.disclosed)} · {ok(v.lagDays) ? `${v.lagDays} days late` : DASH}
        {isFast(v) ? " · fast" : ""}
      </p>
      {showPrices && (
        <div className="mt-1 font-mono text-xs" title={priceNote(live)}>
          <MoveCell label="since the trade (not knowable then)" change={m.sinceTrade} vs={m.vsTrade} title={TRADE_TITLE} />
          <MoveCell label="since made public" change={m.sinceDisclosed} vs={m.vsDisclosed} title={PUBLIC_TITLE(v)} />
        </div>
      )}
      <div className="mt-1">
        <SeatChips v={v} />
      </div>
      <a className="mt-1 inline-block text-xs underline" href={v.pdf} target="_blank" rel="noreferrer noopener">
        the report (PDF)
      </a>
    </li>
  );
}

/** Rows as a table on wide screens and as cards on a phone; price columns hidden when no row has a price. */
function TradeList({ rows, onMember, onOpen }: { rows: TradeView[]; onMember: (b: string) => void; onOpen?: (symbol: string) => void }) {
  const tickers = useMemo(() => [...new Set(rows.map((r) => r.ticker).filter((t): t is string => !!t)), "SPY"], [rows]);
  const live = useLivePrices(tickers, []);
  const get = (t: string | null) => (t ? live.prices.get(t) ?? null : null);
  const spy = get("SPY");
  const showPrices = rows.some((r) => r.ticker && (ok(r.pxTrade) || ok(r.pxDisclosed)));
  return (
    <>
      <div className="mt-2 hidden overflow-x-auto md:block">
        <table className="w-full min-w-[860px] text-left text-sm">
          <thead className="text-xs text-muted">
            <tr>
              <th className="py-1 pr-2 font-normal">Member and committees at the trade</th>
              <th className="py-1 pr-2 font-normal">Stock</th>
              <th className="py-1 pr-2 font-normal">Trade</th>
              <th className="py-1 pr-2 font-normal">Dates</th>
              {showPrices && <th className="py-1 pr-2 font-normal">Price now, and the change</th>}
              <th className="py-1 font-normal">PDF</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((v) => (
              <Row key={v.key} v={v} live={get(v.ticker)} spy={spy} onMember={onMember} onOpen={onOpen} showPrices={showPrices} />
            ))}
          </tbody>
        </table>
      </div>
      <ul className="mt-2 space-y-2 md:hidden">
        {rows.map((v) => (
          <Card key={v.key} v={v} live={get(v.ticker)} spy={spy} onMember={onMember} onOpen={onOpen} showPrices={showPrices} />
        ))}
      </ul>
      {showPrices && <p className="mt-1 text-xs text-muted">Prices: the site's live price feed, as of {clock(spy?.asOf ?? null)} for SPY (hover a price for its own time). {DASH} = no price stored or streaming. No cost is taken off these changes.</p>}
    </>
  );
}

/** Download the rows on screen as CSV, headed by the law line. Personal use only. */
function CsvButton({ rows }: { rows: TradeView[] }) {
  if (!rows.length) return null;
  const save = () => {
    const csv = toCsv(
      rows.map((r) => ({ ...r, seats: r.seats.filter((s) => s.code.length === 4).map((s) => s.name).join("; ") })),
      [["member", "Member"], ["party", "Party"], ["district", "District"], ["owner", "Owner"], ["ticker", "Ticker"], ["asset", "Asset"], ["assetType", "Kind"], ["tx", "Trade"], ["amount", "Amount range"], ["txDate", "Traded"], ["disclosed", "Disclosed"], ["lagDays", "Days late"], ["seats", "Committees at the trade"], ["overlap", "Committee overlap"], ["leadership", "Leadership"], ["pdf", "Report"]],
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

function MemberFold({ bioguide, onOpen, onClose }: { bioguide: string; onOpen?: (symbol: string) => void; onClose: () => void }) {
  const fetchTrades = useServerFn(loadCongressTrades);
  const [load, setLoad] = useState<CongressLoad | null>(null);
  useEffect(() => {
    let alive = true;
    fetchTrades({ data: { member: bioguide, limit: 200 } })
      .then((l) => alive && setLoad(l))
      .catch(() => alive && setLoad({ page: null, unavailable: "did not load" }));
    return () => {
      alive = false;
    };
  }, [fetchTrades, bioguide]);
  const rows = useMemo(() => load?.page?.rows ?? [], [load]);
  const buys = useMemo(() => rows.filter((r) => r.tx === "buy" && r.ticker), [rows]);
  const tickers = useMemo(() => [...new Set(buys.map((r) => r.ticker!)), "SPY"], [buys]);
  const live = useLivePrices(tickers, []);
  const spy = live.prices.get("SPY") ?? null;
  const ex = buys.map((r) => moves(r, live.prices.get(r.ticker!) ?? null, spy).vsDisclosed).filter(ok);
  const first = rows[0];
  const record = congressMemberRecord.members[bioguide] ?? null;
  const persist = congressPersistenceResults as Scored;
  return (
    <section className="mt-3 rounded-xl border border-primary/40 bg-bg p-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="text-base font-semibold">{first ? `${first.member} (${first.party}, ${first.district})` : record ? `${record.name} (${record.party})` : "Member"}</h3>
        <button type="button" className="text-xs underline" onClick={onClose}>
          close
        </button>
      </div>
      <p className="mt-2 text-sm">
        <span className="font-medium">2022-2026 record: </span>
        {recordLine(record)}
      </p>
      <p className="text-xs text-muted">
        A record, not a skill: whether members who did well earlier keep doing well was tested ({congressPersistenceResults.registerId}) and the answer was {verdictWord(persist)}. {persist.headline}
      </p>
      {!load && <p className="mt-2 text-sm text-muted">Loading the member's trades…</p>}
      {load?.unavailable && <p className="mt-2 text-sm text-muted">The member's trades did not load ({load.unavailable}).</p>}
      {first && (
        <>
          <p className="mt-3 text-xs text-muted">Committees{first.seatsAsOf ? ` (as of ${first.seatsAsOf})` : ""}:</p>
          <div className="mt-1">
            <SeatChips v={first} />
          </div>
          <p className="mt-3 text-sm">
            Stored here: {rows.length} trades ({buys.length} stock buys with a ticker, {rows.filter((r) => isSell(r.tx)).length} sales). Since each buy was made public, against SPY to now: {ex.length ? `${ex.filter((x) => x > 0).length} of ${ex.length} ahead, median ` : "no prices yet"}
            {ex.length > 0 && (
              <>
                <span className={tone(median(ex))}>{pct(median(ex))}</span>, middle half {pct(quantile(ex, 0.25))} to {pct(quantile(ex, 0.75))}
              </>
            )}
            {ex.length > 0 && ex.length < MIN_RECORD ? `. Too few to tell (under ${MIN_RECORD}).` : "."}
          </p>
          <p className="text-xs text-muted">Spans differ by trade; no costs taken off; amounts are ranges, so this counts trades, not dollars.</p>
          <TradeList rows={rows} onMember={() => undefined} onOpen={onOpen} />
        </>
      )}
    </section>
  );
}

const AMOUNTS: Array<[string, number | null]> = [["any amount", null], ["$15,001 and up", 15001], ["$50,001 and up", 50001], ["$100,001 and up", 100001], ["$250,001 and up", 250001], ["$1,000,001 and up", 1000001]];
type View = "latest" | "stocks" | "members" | "committees" | "sectors" | "month";
const VIEWS: Array<[View, string]> = [["latest", "Latest disclosures"], ["month", "Most bought and sold this month"], ["stocks", "By stock"], ["members", "By member"], ["committees", "By committee"], ["sectors", "By sector"]];

const sel = "min-h-11 rounded border border-border bg-bg px-2 py-1 text-sm text-fg";
function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="flex flex-col text-xs text-muted">
      {label}
      {children}
    </label>
  );
}

function Names({ list, max = 4 }: { list: string[]; max?: number }) {
  if (!list.length) return <span className="text-muted">{DASH}</span>;
  return (
    <span title={list.join(", ")}>
      {list.slice(0, max).join(", ")}
      {list.length > max ? ` and ${list.length - max} more` : ""}
    </span>
  );
}

function StockTable({ rows, onTicker }: { rows: StockSum[]; onTicker: (t: string) => void }) {
  if (!rows.length) return <p className="mt-2 text-sm text-muted">No disclosed stock trade in this window.</p>;
  const anyCluster = rows.some((r) => r.cluster);
  return (
    <div className="mt-2 overflow-x-auto">
      <table className="w-full min-w-[640px] text-left text-sm">
        <thead className="text-xs text-muted">
          <tr>
            <th className="py-1 pr-2 font-normal">Stock</th>
            <th className="py-1 pr-2 font-normal">Bought by</th>
            <th className="py-1 pr-2 font-normal">Sold by</th>
            <th className="py-1 pr-2 text-right font-normal" title="Members buying minus members selling">Net members</th>
            <th className="py-1 pr-2 text-right font-normal" title="Low ends of the amount ranges added up: a floor, not a total">At least</th>
            <th className="py-1 pr-2 font-normal">Newest</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((s) => (
            <tr key={s.ticker} className="border-t border-border align-top">
              <td className="py-1.5 pr-2">
                <button type="button" className="font-mono font-medium underline decoration-dotted" onClick={() => onTicker(s.ticker)}>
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
                <span className="block text-muted">{s.buys} {s.buys === 1 ? "buy" : "buys"}</span>
              </td>
              <td className="py-1.5 pr-2 text-xs">
                <Names list={s.sellers} />
                <span className="block text-muted">{s.sells} {s.sells === 1 ? "sale" : "sales"}</span>
              </td>
              <td className={`py-1.5 pr-2 text-right font-mono ${tone(s.net)}`}>{s.net > 0 ? `+${s.net}` : s.net}</td>
              <td className="whitespace-nowrap py-1.5 pr-2 text-right font-mono text-xs">
                {s.buyFloor ? <span className="block text-up">{money(s.buyFloor)} bought</span> : null}
                {s.sellFloor ? <span className="block text-down">{money(s.sellFloor)} sold</span> : null}
                {!s.buyFloor && !s.sellFloor ? DASH : null}
              </td>
              <td className="whitespace-nowrap py-1.5 pr-2 text-xs">{day(s.last)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {anyCluster && <p className="mt-1 text-xs text-muted">"Members within 30 days": three or more members bought it with trade dates within 30 days. Tested on 2022-2026: {congressClustersResults.headline}</p>}
    </div>
  );
}

function SummaryViews({ view, onTicker, onMember }: { view: Exclude<View, "latest">; onTicker: (t: string) => void; onMember: (b: string) => void }) {
  const fetchSummary = useServerFn(loadCongressSummary);
  const [days, setDays] = useState(90);
  const [load, setLoad] = useState<CongressSummaryLoad | null>(null);
  const [memberQ, setMemberQ] = useState("");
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
  if (!load) return <p className="mt-3 text-sm text-muted">Loading…</p>;
  if (!load.summary) return <p className="mt-3 text-sm text-muted">This view did not load ({load.unavailable}).</p>;
  const s = load.summary;
  const asOf = `as of ${day(s.asOf)}, from the reports read so far`;
  if (view === "month")
    return (
      <div className="mt-3 grid gap-4 md:grid-cols-2">
        {(["bought", "sold"] as const).map((k) => (
          <div key={k}>
            <h3 className="text-sm font-medium">Most {k} by members, disclosed {day(s.month.from)} to {day(s.asOf)}</h3>
            {s.month[k].length === 0 ? (
              <p className="mt-1 text-sm text-muted">None disclosed in the last 30 days.</p>
            ) : (
              <ol className="mt-1 space-y-1 text-sm">
                {s.month[k].map((r, i) => (
                  <li key={r.ticker}>
                    {i + 1}.{" "}
                    <button type="button" className="font-mono underline decoration-dotted" onClick={() => onTicker(r.ticker)}>
                      {r.ticker}
                    </button>{" "}
                    <span className="text-xs text-muted">{r.asset}</span> · {k === "bought" ? r.buyers.length : r.sellers.length} {(k === "bought" ? r.buyers.length : r.sellers.length) === 1 ? "member" : "members"} ·{" "}
                    <span className="text-xs">
                      <Names list={k === "bought" ? r.buyers : r.sellers} max={3} />
                    </span>
                  </li>
                ))}
              </ol>
            )}
          </div>
        ))}
        <p className="text-xs text-muted md:col-span-2">Ranked by how many different members, then by trades. {shortLabel()}; disclosed sales: {verdictWord(congressSellsResults as Scored)} as a warning.</p>
      </div>
    );
  if (view === "stocks")
    return (
      <div className="mt-3">
        <div className="flex flex-wrap items-end gap-2">
          <Field label="Disclosed in the last">
            <select className={sel} value={days} onChange={(e) => setDays(Number(e.target.value))}>
              {[30, 90, 180, 365, 730].map((d) => (
                <option key={d} value={d}>
                  {d} days
                </option>
              ))}
            </select>
          </Field>
          <span className="text-xs text-muted">
            {s.stocks.total} stocks, {asOf}; the busiest {Math.min(80, s.stocks.total)} shown.
          </span>
        </div>
        <StockTable rows={s.stocks.rows} onTicker={onTicker} />
        {s.clusters.length > 0 && (
          <Fold summary={`Groups of 3 or more members buying the same stock, last 12 months (${s.clusters.length})`} hint="no edge in the 2022-2026 test" className="mt-3" inset>
            <ul className="space-y-1 text-xs">
              {s.clusters.map((c) => (
                <li key={`${c.ticker}-${c.day}`}>
                  <button type="button" className="font-mono underline decoration-dotted" onClick={() => onTicker(c.ticker)}>
                    {c.ticker}
                  </button>
                  , completed {day(c.day)}: {c.members.map((m) => `${m.name} (${m.party})`).join(", ")}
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
        <div className="flex flex-wrap items-end gap-2">
          <Field label="Find a member">
            <input className={`${sel} w-48`} value={memberQ} onChange={(e) => setMemberQ(e.target.value)} placeholder="name, state, committee" />
          </Field>
          <span className="text-xs text-muted">
            {s.members.length} filers, {asOf}. Record = 2022-2026 disclosed stock buys, 60 sessions after the disclosure, against SPY after a 0.2% cost.
          </span>
        </div>
        <div className="mt-2 overflow-x-auto">
          <table className="w-full min-w-[720px] text-left text-sm">
            <thead className="text-xs text-muted">
              <tr>
                <th className="py-1 pr-2 font-normal">Member</th>
                <th className="py-1 pr-2 text-right font-normal">Trades stored</th>
                <th className="py-1 pr-2 text-right font-normal">Buys / sales</th>
                <th className="py-1 pr-2 text-right font-normal" title={`Median days from trade to disclosure; fast = within ${FAST_DAYS} days`}>Days late</th>
                <th className="py-1 pr-2 font-normal">2022-2026 record (n, average vs SPY, middle half)</th>
              </tr>
            </thead>
            <tbody>
              {list.slice(0, 200).map((m) => {
                const r = m.bioguide ? congressMemberRecord.members[m.bioguide] ?? null : null;
                return (
                  <tr key={m.key} className="border-t border-border align-top">
                    <td className="py-1.5 pr-2">
                      {m.bioguide ? (
                        <button type="button" className="text-left font-medium underline decoration-dotted" onClick={() => onMember(m.bioguide!)}>
                          {m.name}
                        </button>
                      ) : (
                        <span className="font-medium">{m.name}</span>
                      )}
                      <span className="block text-xs text-muted">
                        {m.party} · {m.district}
                        {m.committees.length ? ` · ${m.committees.slice(0, 3).join(", ")}${m.committees.length > 3 ? "…" : ""}` : ""}
                      </span>
                    </td>
                    <td className="py-1.5 pr-2 text-right font-mono">{m.trades}</td>
                    <td className="py-1.5 pr-2 text-right font-mono">
                      {m.buys} / {m.sells}
                    </td>
                    <td className="py-1.5 pr-2 text-right font-mono text-xs">
                      {ok(m.medianLag) ? Math.round(m.medianLag) : DASH}
                      {m.fast ? <span className="block text-muted">{m.fast} fast</span> : null}
                    </td>
                    <td className="py-1.5 pr-2 text-xs">
                      {r ? (
                        <>
                          n {r.n} · <span className={tone(r.mean)}>{pct(r.mean)}</span> · {pct(r.q1)} to {pct(r.q3)}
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
        </div>
        <p className="mt-1 text-xs text-muted">A record is not skill: {congressPersistenceResults.headline}</p>
      </div>
    );
  }
  const groups = view === "committees" ? s.committees : s.sectors;
  return (
    <div className="mt-3">
      <p className="text-xs text-muted">
        {view === "committees" ? "Every stored trade under each full committee the member sat on at the trade date (a trade counts once per committee)." : "Every stored trade by the stock's sector (the site's listing file; – when it has none)."} {asOf}.
      </p>
      <div className="mt-2 overflow-x-auto">
        <table className="w-full min-w-[600px] text-left text-sm">
          <thead className="text-xs text-muted">
            <tr>
              <th className="py-1 pr-2 font-normal">{view === "committees" ? "Committee" : "Sector"}</th>
              <th className="py-1 pr-2 text-right font-normal">Trades</th>
              <th className="py-1 pr-2 text-right font-normal">Buys / sales</th>
              <th className="py-1 pr-2 text-right font-normal">Members</th>
              {view === "committees" && <th className="py-1 pr-2 text-right font-normal" title="The site's map puts the stock's sector under this committee">Overlap</th>}
              <th className="py-1 pr-2 font-normal">Most traded</th>
            </tr>
          </thead>
          <tbody>
            {groups.map((g) => (
              <tr key={g.key} className="border-t border-border align-top">
                <td className="py-1.5 pr-2">{g.name}</td>
                <td className="py-1.5 pr-2 text-right font-mono">{g.trades}</td>
                <td className="py-1.5 pr-2 text-right font-mono">
                  {g.buys} / {g.sells}
                </td>
                <td className="py-1.5 pr-2 text-right font-mono">{g.members}</td>
                {view === "committees" && <td className="py-1.5 pr-2 text-right font-mono">{g.overlap}</td>}
                <td className="py-1.5 pr-2 text-xs">
                  {g.top.map((t, i) => (
                    <span key={t.ticker}>
                      {i ? ", " : ""}
                      <button type="button" className="font-mono underline decoration-dotted" onClick={() => onTicker(t.ticker)}>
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
      {view === "committees" && <p className="mt-1 text-xs text-muted">Committee overlap was tested on 2022-2026: overlapping buys did no better than the rest.</p>}
    </div>
  );
}

/** The Markets tab: the plain answer first, then the views, filters, the member fold, the method and the law. */
export function CongressTradesTab({ onOpen }: { onOpen?: (symbol: string) => void }) {
  const fetchTrades = useServerFn(loadCongressTrades);
  const fetchForward = useServerFn(loadCongressForward);
  const [view, setView] = useState<View>("latest");
  const [f, setF] = useState<CongressFilters>({ limit: 60, offset: 0 });
  const [qText, setQText] = useState("");
  const [load, setLoad] = useState<CongressLoad | null>(null);
  const [member, setMember] = useState<string | null>(null);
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
    set({ ticker: t });
    setView("latest");
    setFiltersOpen(true);
  };
  // The filter list is long (every committee, every member), so it starts folded and opens when one is set.
  const activeFilters = [f.tx, f.buysOnly, f.assetType, f.party, f.committee, f.member, f.ticker, f.amountMin, f.from, f.to, f.fastOnly, f.overlapOnly, f.q].filter((x) => x != null && x !== false && x !== "").length;
  const [filtersOpen, setFiltersOpen] = useState(false);
  const c = page?.meta.counts;
  const results = congressTradesResults as { status?: string };
  return (
    <section className="rounded-xl border border-border bg-surface p-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-lg font-semibold">Politicians' trades</h2>
        <Pill tone={anyPassed ? "accent" : "muted"}>{anyPassed ? "A test passed in part: see the Tests tab" : "Tested: no edge found so far"}</Pill>
      </div>
      <div className="mt-2">
        <LeadBlock asOf={page?.meta.indexRead ? `index read ${day(page.meta.indexRead)}` : null} />
      </div>
      <p className="mt-2 max-w-[70ch] text-sm text-muted">
        Every trade members of the House disclosed in their Periodic Transaction Reports (buys, sales, options, funds and bonds, with the amount ranges the law asks for), the committees each member sat on at the trade date, how late it was disclosed, and how the stock moved since the trade and since it was made public. House only: the Senate waits for the owner's decision.
      </p>

      <div className="mt-3 flex flex-wrap gap-1" role="tablist" aria-label="Views">
        {VIEWS.map(([k, label]) => (
          <button key={k} type="button" role="tab" aria-selected={view === k} className={`min-h-11 rounded-full border px-3 text-sm ${view === k ? "border-primary bg-primary/10 text-primary" : "border-border text-muted"}`} onClick={() => setView(k)}>
            {label}
          </button>
        ))}
      </div>

      {member && <MemberFold bioguide={member} onOpen={onOpen} onClose={() => setMember(null)} />}

      {view !== "latest" && <SummaryViews view={view} onTicker={showTicker} onMember={setMember} />}

      {view === "latest" && (
        <>
          <Fold
            summary="Filter the trades"
            hint={activeFilters ? `${activeFilters} set` : "trade, kind, party, committee, member, ticker, amount, dates"}
            open={filtersOpen}
            onToggle={setFiltersOpen}
            className="mt-3"
            inset
          >
          <div className="flex flex-wrap items-end gap-2 text-sm">
            <Field label="Trade">
              <select className={sel} value={f.tx ?? (f.buysOnly ? "buy" : "")} onChange={(e) => set({ tx: e.target.value || null, buysOnly: false })}>
                <option value="">buys and sales</option>
                <option value="buy">buys</option>
                <option value="sell">sales (full and partial)</option>
                <option value="other">exchanges</option>
              </select>
            </Field>
            <Field label="Kind">
              <select className={sel} value={f.assetType ?? ""} onChange={(e) => set({ assetType: e.target.value || null })}>
                <option value="">any</option>
                <option value="stock">stocks</option>
                <option value="option">options</option>
                <option value="fund">funds</option>
                <option value="bond">bonds</option>
                <option value="crypto">crypto</option>
                <option value="other">other</option>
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
            <Field label="Committee">
              <select className={`${sel} max-w-[14rem]`} value={f.committee ?? ""} onChange={(e) => set({ committee: e.target.value || null })}>
                <option value="">any</option>
                {(page?.committees ?? []).map((k) => (
                  <option key={k.code} value={k.code}>
                    {k.name}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Member">
              <select className={`${sel} max-w-[14rem]`} value={f.member ?? ""} onChange={(e) => set({ member: e.target.value || null })}>
                <option value="">any</option>
                {(page?.members ?? []).map((m) => (
                  <option key={m.bioguide} value={m.bioguide}>
                    {m.name} ({m.party}, {m.state})
                  </option>
                ))}
              </select>
            </Field>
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
            <Field label="Disclosed from">
              <input type="date" className={sel} value={f.from ?? ""} onChange={(e) => set({ from: e.target.value || null })} />
            </Field>
            <Field label="to">
              <input type="date" className={sel} value={f.to ?? ""} onChange={(e) => set({ to: e.target.value || null })} />
            </Field>
            <label className="flex items-center gap-1 text-xs">
              <input type="checkbox" checked={!!f.fastOnly} onChange={(e) => set({ fastOnly: e.target.checked })} /> disclosed within {FAST_DAYS} days
            </label>
            <label className="flex items-center gap-1 text-xs">
              <input type="checkbox" checked={!!f.overlapOnly} onChange={(e) => set({ overlapOnly: e.target.checked })} /> committee overlap only
            </label>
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
              <button type="submit" className="min-h-11 rounded border border-border px-3 text-sm">
                Go
              </button>
            </form>
          </div>
          {activeFilters > 0 && (
            <button type="button" className="mt-2 min-h-11 rounded border border-border px-3 text-sm text-muted hover:text-fg" onClick={() => { setQText(""); setF({ limit: f.limit ?? 60, offset: 0 }); }}>
              Clear the filters
            </button>
          )}
          </Fold>

          {!load && <p className="mt-3 text-sm text-muted">Loading the disclosures…</p>}
          {load?.unavailable && <p className="mt-3 text-sm text-muted">The disclosures did not load ({load.unavailable}).</p>}
          {page && page.total === 0 && <p className="mt-3 text-sm text-muted">{c && c.rows === 0 ? "No report has been read yet: the collector reads the House index once a day and at most six new reports a run, newest first." : "No disclosed trade matches these filters."}</p>}
          {page && page.total > 0 && (
            <>
              <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs text-muted">
                  {page.total.toLocaleString("en-US")} {page.total === 1 ? "trade matches" : "trades match"}; showing {(f.offset ?? 0) + 1}–{Math.min(page.total, (f.offset ?? 0) + page.rows.length)}, newest disclosure first. Index last read {page.meta.indexRead ? day(page.meta.indexRead) : DASH}.
                </p>
                <CsvButton rows={page.rows} />
              </div>
              <TradeList rows={page.rows} onMember={setMember} onOpen={onOpen} />
              <div className="mt-2 flex gap-2 text-xs">
                <button type="button" className="min-h-11 rounded border border-border px-3 text-sm disabled:opacity-40" disabled={(f.offset ?? 0) === 0} onClick={() => setF((cur) => ({ ...cur, offset: Math.max(0, (cur.offset ?? 0) - (cur.limit ?? 60)) }))}>
                  Newer
                </button>
                <button type="button" className="min-h-11 rounded border border-border px-3 text-sm disabled:opacity-40" disabled={(f.offset ?? 0) + page.rows.length >= page.total} onClick={() => setF((cur) => ({ ...cur, offset: (cur.offset ?? 0) + (cur.limit ?? 60) }))}>
                  Older
                </button>
              </div>
            </>
          )}
        </>
      )}

      {page && page.scanned.length > 0 && (
        <Fold summary={`Scanned paper filings, not read (${c?.scanned ?? page.scanned.length})`} hint="a scan has no text; open the PDF to read it" className="mt-3" inset>
          <ul className="space-y-1 text-xs">
            {page.scanned.map((s) => (
              <li key={s.docId}>
                {s.member} ({s.state}), disclosed {day(s.disclosed)}:{" "}
                <a className="underline" href={s.pdf} target="_blank" rel="noreferrer noopener">
                  report {s.docId}
                </a>
                {s.status !== "scanned" ? ` (${s.status})` : ""}
              </li>
            ))}
          </ul>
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
            Forward record (register 2026-12-07-congress-trades-forward): every disclosed stock buy in a report first read from 2026-12-08, entered at the first close after the site stored it, graded against SPY 60 sessions later.{" "}
            {fwd ? `${fwd.events} events so far, ${fwd.entered} entered, ${fwd.graded} graded${ok(fwd.meanExcess) ? `, mean ${pct(fwd.meanExcess)} against SPY` : ""}.` : fwd === null ? "Not available here." : "Loading…"}
          </p>
        </div>
      </Fold>

      <Fold summary="How this is built, and the law" hint="sources, map, counts" className="mt-3" inset>
        <div className="space-y-2 text-xs text-muted">
          <p className="text-fg">{LAW_LINE} The CSV button is for your own use only.</p>
          <p>{SENATE_LINE}</p>
          <p>
            Source: the House Clerk's financial-disclosure index (disclosures-clerk.house.gov), read once a day, and each Periodic Transaction Report PDF, read once and kept. E-filed reports are text and are parsed here; paper filings are scans and are listed above with their links, unread. Members, parties and committee seats: the
            public-domain congress-legislators project, read once a day; seats are kept as a dated copy whenever they change, so a trade is shown with the seats stored on or before its trade date (before the first stored copy, the earliest one in the same Congress, marked as such). Prices at the trade date and at the
            first close after the disclosure, for the stock and for SPY, are stored once from the site's price feed; the price now is live.
          </p>
          {c && (
            <p>
              Reports listed {c.reports.toLocaleString("en-US")}; read {c.read.toLocaleString("en-US")} (text {c.text}, scanned {c.scanned}, unreadable {c.unreadable}, missing {c.missing}); waiting {c.pending}. Rows {c.rows.toLocaleString("en-US")}. Reports matched to a member {c.matchedReports} of {c.read - c.missing}; stock rows with a ticker {c.stockWithTicker} of {c.stockRows}. Index last read {page?.meta.indexRead ? day(page.meta.indexRead) : DASH}; members last read {page?.meta.membersRead ? day(page.meta.membersRead) : DASH}.
              {Object.keys(page?.meta.refusal ?? {}).length ? ` Paused today after a refusal: ${Object.keys(page!.meta.refusal).join(", ")}.` : ""}
            </p>
          )}
          <p>
            A member is matched by name, state and district against the legislators file; an unmatched filer is shown by the name on the report, never guessed. A ticker comes from the report's own "(TICKER)"; an asset without one is matched to the site's listing file only on its exact name, else shown as {DASH}. Amounts are the
            ranges the law asks for, not exact sums ("at least" adds up their low ends). "Spouse", "joint" and "child" are the report's owner codes. "Fast" = disclosed within {FAST_DAYS} days of the trade.
          </p>
          <p className="text-fg">The committee-to-sector map (the site's own, not an official list):</p>
          <ul className="list-disc space-y-0.5 pl-4">
            {JURISDICTION.map((r) => (
              <li key={r.code}>
                <span className="text-fg">{r.name}</span> ({r.code}): {r.broad ? "broad, never flagged" : r.tags.length ? r.tags.join(", ") : "no sector"}. {r.why}
              </li>
            ))}
          </ul>
          <p>Published research is mixed: early studies found excess returns, later ones on STOCK Act-era disclosures mostly did not. {results.status === "scored" ? "" : "The history test is not yet scored."}</p>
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
            <span className="font-mono">{v.ticker ?? DASH}</span> · {v.member} ({v.party}, {v.district}) · {v.amount} · disclosed {day(v.disclosed)}
            {ok(v.lagDays) ? `, ${v.lagDays} days after the trade` : ""}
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
    Promise.all([fetchTrades({ data: { ticker: symbol, limit: 100 } }).catch(() => null), fetchActivity({ data: { symbols: [symbol] } }).catch(() => null)]).then(([l, a]) => alive && setLoad({ symbol, l, a: a?.[symbol.toUpperCase()] ?? null }));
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
        <p className="mt-1 text-sm text-muted">No House member has disclosed a trade in {symbol} in the reports read so far.</p>
      ) : (
        <>
          <p className="mt-1 text-sm">
            {line ?? `No member bought or sold ${symbol} in the last 90 days`} <span className="text-muted">({shortLabel()}).</span>
            {a?.cluster ? <span className="ml-1 text-xs text-muted">Three or more members bought it within 30 days: tested on 2022-2026, groups like this had no edge.</span> : null}
          </p>
          <p className="text-xs text-muted">
            {page.total} disclosed {page.total === 1 ? "trade" : "trades"} in {symbol} since the site started reading reports ({page.rows.filter((r) => r.tx === "buy").length} buys and {page.rows.filter((r) => isSell(r.tx)).length} sales among the newest {page.rows.length}).
          </p>
          <TradeList rows={shown} onMember={() => undefined} />
          {page.rows.length > 6 && (
            <button type="button" className="mt-1 text-xs underline" onClick={() => setAll((x) => !x)}>
              {all ? "Show fewer" : `Show all ${page.rows.length}`}
            </button>
          )}
          {page.total > page.rows.length && <p className="text-xs text-muted">and {page.total - page.rows.length} older on the Politicians' trades tab.</p>}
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
