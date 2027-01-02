// The tab "Hedge funds and other big investors" (fund2; owner 2026-12-30: "Make this its own tab"), and the one line on a
// stock's page that leads to it. Every sentence about what the figures are stands in src/lib/funds/view.ts. One list at a
// time, so a phone shows a short page; a row opens a stock or a manager in place. Descriptions only: nothing here is a tested
// signal, no rating reads it, and it carries no arrow, score or gain.
import { useServerFn } from "@tanstack/react-start";
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { Fold } from "@/components/ui/fold";
import { SegmentedControl } from "@/components/ui/segmented";
import { useShowFirst } from "@/components/ui/show-first";
import { useUrlState, useUrlText } from "@/components/ui/use-url-state";
import type { Group, ListName } from "@/lib/funds/changes";
import { loadFundLine, loadFundManager, loadFundStock, loadFunds, searchFunds, type FundsHome } from "@/lib/funds/funds.functions";
import { LISTS, MONEY_NOTE, NOBODY, NOTHING_YET, ONE_QUARTER, SEARCH_LEAST, asOf, asOfOne, count, dayWords, didWords, dollars, leftOut, listsFor, rowWords, share, since, stockLineWords, toldWords, topWords, unfitWords, type Found, type HolderRow, type Home, type ManagerRow, type ManagerView, type Position, type StockLineView, type StockName, type StockView } from "@/lib/funds/view";
import { marketHref } from "@/lib/market-address";

type Open = (what: "fund" | "stock", key: string) => void;
const CARD = "rounded-xl border border-border bg-surface p-4", FIRST = 10;
const FIELD = "min-h-11 w-full rounded-lg border border-border bg-surface px-3 text-base sm:text-sm";

/** One pressable row: a name with a line under it, a figure on the right. */
function Line({ onOpen, name, tag, under, figure, side }: { onOpen: () => void; name: string; tag?: string | null; under?: string; figure: string; side?: string }) {
  return (
    <li className="border-t border-border first:border-t-0">
      <button type="button" onClick={onOpen} className="flex min-h-11 w-full items-baseline justify-between gap-3 py-2 text-left hover:bg-primary/5">
        <span className="min-w-0">
          <span className="block break-words text-sm font-medium">{tag && <span className="mr-2 font-mono font-semibold">{tag}</span>}{name}</span>
          {under && <span className="block text-xs text-muted">{under}</span>}
        </span>
        <span className="max-w-[45%] shrink-0 text-right">
          <span className="block text-sm font-semibold tabular-nums">{figure}</span>
          {side && <span className="block text-xs text-muted">{side}</span>}
        </span>
      </button>
    </li>
  );
}
const Stamp = ({ children }: { children: ReactNode }) => <p className="text-xs text-muted" data-fund-as-of="">{children}</p>;
const stockName = (r: StockName) => (r.cls && !/^(COM|COMMON STOCK|COMMON)$/i.test(r.cls) ? `${r.name}, ${r.cls}` : r.name);

function Lists({ home, open }: { home: Extract<Home, { ready: true }>; open: Open }) {
  const there = listsFor(home.stamp), names = LISTS.map((l) => l.k), [asked, setList] = useUrlState<ListName>("list", names, there[0].k), [group, setGroup] = useUrlState<Group>("kind", ["stocks", "funds"], "stocks");
  const def = there.find((l) => l.k === asked) ?? there[0], rows = home.lists[group][def.k] ?? [], { shown, more } = useShowFirst(rows, FIRST, group === "stocks" ? "stocks" : "funds");
  return (
    <section className={CARD} aria-label={def.label} data-testid="funds-lists">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
        <label className="flex-1 text-xs text-muted">Show
          <select value={def.k} onChange={(e) => setList(e.target.value as ListName)} className={`${FIELD} mt-1 text-fg`}>{there.map((l) => <option key={l.k} value={l.k}>{l.label}</option>)}</select>
        </label>
        <SegmentedControl<Group> label="Stocks or exchange-traded funds" value={group} onChange={setGroup} options={[{ value: "stocks", label: "Stocks" }, { value: "funds", label: "Exchange-traded funds" }]} />
      </div>
      <h2 className="mt-4 text-lg font-semibold">{def.label}</h2>
      <p className="text-sm text-muted">{def.what}</p>
      <Stamp>{asOf(home.stamp)}{def.pair ? `. ${since(home.stamp)}` : ""}</Stamp>
      {rows.length === 0 ? <p className="mt-2 text-sm text-muted">None this quarter.</p> : <ol className="mt-2" key={`${def.k}-${group}`}>{shown.map((r) => { const w = rowWords(def.k, r); return <Line key={r.s} onOpen={() => open("stock", String(r.s))} tag={r.ticker} name={stockName(r)} under={w.under} figure={w.figure} />; })}</ol>}
      {more}
      {(def.k === "mostBought" || def.k === "mostSold") && <p className="mt-2 text-xs text-muted">{MONEY_NOTE}</p>}
      {!home.stamp.before && <p className="mt-2 text-sm text-muted">{ONE_QUARTER}</p>}
    </section>
  );
}

function Managers({ rows, stamp, open }: { rows: readonly ManagerRow[]; stamp: Extract<Home, { ready: true }>["stamp"]; open: Open }) {
  const { shown, more } = useShowFirst(rows, FIRST, "managers");
  return (
    <section className={CARD} data-testid="funds-managers">
      <h2 className="text-lg font-semibold">Largest managers</h2>
      <p className="text-sm text-muted">By the US stocks they reported. Search above for any other.</p>
      <Stamp>{asOf(stamp)}</Stamp>
      <ol className="mt-2">{shown.map((m) => <Line key={m.cik} onOpen={() => open("fund", m.cik)} name={m.name} under={`filed ${dayWords(m.filed)}; ${count(m.stocks, "position", "positions")}`} figure={dollars(m.value)} />)}</ol>
      {more}
    </section>
  );
}

function Search({ open }: { open: Open }) {
  const ask = useServerFn(searchFunds), [q, setQ] = useState(""), [found, setFound] = useState<Found | null | undefined>(undefined), turn = useRef(0);
  const go = (e: FormEvent) => { e.preventDefault(); if (q.trim().length < SEARCH_LEAST) return; const mine = ++turn.current; ask({ data: { q } }).then((r) => mine === turn.current && setFound(r)).catch(() => mine === turn.current && setFound(null)); };
  return (
    <section className={CARD} data-testid="funds-search">
      <form onSubmit={go} role="search" className="flex items-end gap-2">
        <label className="flex-1 text-xs text-muted">Find a manager or a stock
          <input type="search" value={q} onChange={(e) => { setQ(e.target.value); if (!e.target.value) { turn.current++; setFound(undefined); } }} placeholder="Name or ticker" className={`${FIELD} mt-1 text-fg`} />
        </label>
        <button type="submit" className="min-h-11 rounded-lg border border-border px-4 text-sm font-medium hover:bg-surface-2">Search</button>
      </form>
      <div aria-live="polite">
        {found === null && <p className="mt-2 text-sm text-muted">The search did not answer. Try again in a moment.</p>}
        {found && !found.managers.length && !found.stocks.length && <p className="mt-2 text-sm text-muted">Nothing by that name in the newest reports.</p>}
        {found && found.managers.length > 0 && <><h3 className="mt-3 text-xs text-muted">Managers</h3><ul>{found.managers.map((m) => <Line key={m.cik} onOpen={() => open("fund", m.cik)} name={m.name} figure={m.state} />)}</ul></>}
        {found && found.stocks.length > 0 && <><h3 className="mt-3 text-xs text-muted">Stocks and funds</h3><ul>{found.stocks.map((s) => <Line key={s.s} onOpen={() => open("stock", String(s.s))} tag={s.ticker} name={stockName(s)} figure="" />)}</ul></>}
      </div>
    </section>
  );
}

const Fact = ({ name, children }: { name: string; children: ReactNode }) => <div className="flex justify-between gap-3 border-t border-border py-2 text-sm first:border-t-0"><dt className="text-muted">{name}</dt><dd className="text-right font-medium">{children}</dd></div>;
const Back = ({ onBack }: { onBack: () => void }) => <button type="button" onClick={onBack} className="min-h-11 text-sm text-primary hover:underline">Back to the lists</button>;

/** Fetches one page of the tab; asks again when its key changes. */
function usePage<T>(ask: () => Promise<{ view: T | null; failed: boolean }>, key: string): { view: T | null; failed: boolean } | null {
  const [got, setGot] = useState<{ key: string; r: { view: T | null; failed: boolean } } | null>(null), latest = useRef(ask);
  latest.current = ask;
  useEffect(() => { let live = true; latest.current().then((r) => live && setGot({ key, r })).catch(() => live && setGot({ key, r: { view: null, failed: true } })); return () => { live = false; }; }, [key]);
  return got?.key === key ? got.r : null;
}
const Waiting = ({ got, none }: { got: { failed: boolean } | null; none: string }) => <p className="text-sm text-muted">{!got ? "Loading…" : got.failed ? "The store did not answer. Try again in a moment." : none}</p>;

const PARTS = ["holds", "bought", "sold", "new", "closed"] as const;
type Part = (typeof PARTS)[number];
const PART_WORDS: Record<Part, string> = { holds: "Holds", bought: "Bought more", sold: "Sold some", new: "New", closed: "Closed" };
export function ManagerPage({ v, open }: { v: ManagerView; open: Open }) {
  const [part, setPart] = useState<Part>("holds"), rows: Position[] = part === "holds" ? v.holds : v.moves?.[part].rows ?? [], all = part === "holds" ? v.stocks : v.moves?.[part].n ?? 0, { shown, more } = useShowFirst(rows, FIRST, "positions"), pair = v.stamp.before != null;
  return (
    <section className={CARD} data-testid="funds-manager">
      <h2 className="break-words text-lg font-semibold">{v.name}{v.state && <span className="ml-2 text-sm font-normal text-muted">{v.state}</span>}</h2>
      <Stamp>{asOfOne(v.stamp.quarter, v.filed)}</Stamp>
      <dl className="mt-2">
        <Fact name="Worth of the positions">{v.unfit === "now" ? "not to be trusted" : dollars(v.value)}</Fact>
        <Fact name="Positions">{v.stocks.toLocaleString("en-US")}</Fact>
        <Fact name="In its ten largest">{share(v.top10)}</Fact>
        {v.turnover != null && <Fact name="Of its list swapped in the quarter">{share(v.turnover)}</Fact>}
      </dl>
      {v.doubleOf && <p className="mt-2 text-sm text-muted">The same shares are also reported by {v.doubleOf}, so this report is left out of the lists and its changes are not told.</p>}
      {v.unfit && <p className="mt-2 text-sm text-muted">{unfitWords(v.unfit, v.stamp)}</p>}
      {pair && !v.filedBefore && <p className="mt-2 text-sm text-muted">It filed no report for {dayWords(v.stamp.before!)}, so nothing can be called bought or new.</p>}
      {v.moves && <SegmentedControl<Part> className="mt-3" label="Which positions" value={part} onChange={setPart} options={PARTS.map((k) => ({ value: k, label: k === "holds" ? PART_WORDS[k] : `${PART_WORDS[k]} (${v.moves![k].n.toLocaleString("en-US")})` }))} />}
      <h3 className="mt-3 text-sm font-semibold">{part === "holds" ? "What it held, largest first" : `${PART_WORDS[part]} since ${dayWords(v.stamp.before!)}, filed ${dayWords(v.filed)}`}</h3>
      {rows.length === 0 ? <p className="mt-1 text-sm text-muted">None.</p> : (
        <ol key={part}>{shown.map((p) => <Line key={p.s} onOpen={() => open("stock", String(p.s))} tag={p.ticker} name={stockName(p)} under={didWords(p.told, p.change, v.moves != null)} figure={part === "holds" ? share(p.part) : dollars(p.money)} side={part === "holds" ? (p.value == null ? "" : dollars(p.value)) : part === "closed" ? "" : p.part == null ? "" : `${share(p.part)} of its list`} />)}</ol>
      )}
      {more}
      {all > rows.length && <p className="mt-1 text-xs text-muted">The {rows.length} largest of {all.toLocaleString("en-US")}.</p>}
      {part !== "holds" && <p className="mt-2 text-xs text-muted">{MONEY_NOTE}</p>}
      {v.options > 0 && <p className="mt-2 text-xs text-muted">It also reported {count(v.options, "option position", "option positions")} (puts and calls), not counted here.</p>}
      {v.corrections.map((c, i) => <p key={i} className="mt-2 text-xs text-muted">{c.added ? "Added positions" : "A corrected report"} came on {dayWords(c.filed)}; the first report stands here.</p>)}
      {v.secret && <p className="mt-2 text-xs text-muted">It told the SEC that some positions are kept back for a time.</p>}
    </section>
  );
}

function People({ title, rows, pair, open, change }: { title: string; rows: readonly HolderRow[]; pair: boolean; open: Open; change?: boolean }) {
  const { shown, more } = useShowFirst(rows, FIRST, "managers");
  if (!rows.length) return null;
  return (
    <>
      <h3 className="mt-4 text-sm font-semibold">{title}</h3>
      <ol>{shown.map((h) => { const d = h.now - h.before; return <Line key={h.cik} onOpen={() => open("fund", h.cik)} name={h.name} under={change ? toldWords(h.told, pair) : didWords(h.told, d, pair)} figure={change ? `${Math.abs(d).toLocaleString("en-US")} ${d < 0 ? "fewer" : "more"}` : h.now.toLocaleString("en-US")} />; })}</ol>
      {more}
    </>
  );
}
export function StockPage({ v, open }: { v: StockView; open: Open }) {
  const pair = v.stamp.before != null;
  return (
    <section className={CARD} data-testid="funds-stock">
      <h2 className="break-words text-lg font-semibold">{v.ticker && <span className="mr-2 font-mono">{v.ticker}</span>}{stockName(v)}</h2>
      <Stamp>{asOf(v.stamp)}{pair ? `. ${since(v.stamp)}` : ""}</Stamp>
      <dl className="mt-2">
        <Fact name="Managers who hold it">{v.holders.toLocaleString("en-US")}{v.was != null && <span className="font-normal text-muted"> (a quarter earlier {v.was.toLocaleString("en-US")})</span>}</Fact>
        <Fact name="Shares they hold">{v.shares.toLocaleString("en-US")}{v.value != null && <span className="font-normal text-muted"> ({dollars(v.value)})</span>}</Fact>
        {v.buyers != null && v.sellers != null && <Fact name="Bought and sold">{v.buyers.toLocaleString("en-US")} bought, {v.sellers.toLocaleString("en-US")} sold</Fact>}
        {v.opened != null && v.closed != null && <Fact name="Among them">{v.opened.toLocaleString("en-US")} new, {v.closed.toLocaleString("en-US")} closed</Fact>}
      </dl>
      <People title="Largest holders, by shares" rows={v.holds} pair={pair} open={open} />
      <People title="Bought the most shares" rows={v.bought} pair={pair} open={open} change />
      <People title="Sold the most shares" rows={v.sold} pair={pair} open={open} change />
      {v.ticker && <p className="mt-3 text-sm"><a href={marketHref(v.ticker)} className="underline underline-offset-2 hover:text-fg">Open {v.ticker}&apos;s page</a></p>}
    </section>
  );
}
function ManagerAt({ cik, open }: { cik: string; open: Open }) {
  const ask = useServerFn(loadFundManager), got = usePage(() => ask({ data: { cik } }), cik);
  return got?.view ? <ManagerPage key={cik} v={got.view} open={open} /> : <Waiting got={got} none="No report of this manager is in the newest quarter." />;
}
function StockAt({ at, open }: { at: string; open: Open }) {
  const ask = useServerFn(loadFundStock), got = usePage(() => ask({ data: { key: at } }), at);
  return got?.view ? <StockPage key={at} v={got.view} open={open} /> : <Waiting got={got} none="No large manager's report of the newest quarter names this stock under a ticker we could match." />;
}

/** The tab once something is read: what these figures are, then the lists, or one manager, or one stock. */
export function FundsBody({ home, fund, stock, open, back }: { home: Extract<Home, { ready: true }>; fund: string; stock: string; open: Open; back: () => void }) {
  return (
    <div className="space-y-4">
      <div className="space-y-1 text-sm" data-testid="funds-top"><p>{topWords(home.stamp)}</p><p className="text-muted">{NOBODY}</p></div>
      {fund || stock ? <><Back onBack={back} />{fund ? <ManagerAt cik={fund} open={open} /> : <StockAt at={stock} open={open} />}</> : (
        <>
          <Search open={open} />
          <Lists home={home} open={open} />
          <Managers rows={home.managers} stamp={home.stamp} open={open} />
          <Fold summary="What is counted and what is missing"><ul className="list-disc space-y-1 pl-5 text-sm text-muted">{leftOut(home.counts).map((t) => <li key={t}>{t}</li>)}</ul></Fold>
        </>
      )}
    </div>
  );
}
export const NothingYet = () => <p className="text-sm" data-testid="funds-nothing">{NOTHING_YET}</p>;
export function FundsTab() {
  const get = useServerFn(loadFunds), [data, setData] = useState<FundsHome | null | undefined>(undefined), [fund, setFund] = useUrlText("fund"), [stock, setStock] = useUrlText("stock"), at = useRef<HTMLDivElement>(null);
  useEffect(() => { let live = true; get().then((d) => live && setData(d)).catch(() => live && setData(null)); return () => { live = false; }; }, [get]);
  const show: Open = (what, key) => { setFund(what === "fund" ? key : ""); setStock(what === "stock" ? key : ""); at.current?.scrollIntoView({ block: "start" }); };
  return (
    <div ref={at} className="scroll-mt-24" data-testid="funds-tab">
      {data === undefined ? <p className="min-h-[60dvh] text-sm text-muted">Loading…</p> : !data?.home ? <p className="text-sm text-muted">This page is not available right now. {data?.unavailable}</p> : !data.home.ready ? <NothingYet /> : <FundsBody home={data.home} fund={fund} stock={stock} open={show} back={() => { setFund(""); setStock(""); }} />}
    </div>
  );
}

/** On a stock's own page: one line that leads to the tab. Nothing at all while nothing is read or nobody reports the stock. */
export function FundLine({ symbol }: { symbol: string }) {
  const get = useServerFn(loadFundLine), [l, setL] = useState<StockLineView | null>(null);
  useEffect(() => { let live = true; setL(null); get({ data: { symbol } }).then((x) => live && setL(x)).catch(() => undefined); return () => { live = false; }; }, [get, symbol]);
  return l ? <FundLineText l={l} symbol={symbol} /> : null;
}
export const FundLineText = ({ l, symbol }: { l: StockLineView; symbol: string }) => (
  <p className="text-sm text-muted" data-fund-line="">{stockLineWords(l)} <a href={`/?tab=funds&stock=${encodeURIComponent(symbol)}`} className="underline underline-offset-2 hover:text-fg">Who holds {symbol}</a></p>
);
