// After hours, overnight and pre-market (owner 2026-12-06: "we need to also monitor after hours activity to help
// predict movements during market open"). The Live tab's session lead shows the movers table, the overnight backdrop
// and the futures-implied open; the stock page shows one card; Explosive, Under $10 and board rows carry a chip. One
// server call every five minutes at most (two kv rows, written by the collector step "after hours"). Readings of
// "likely open" or "continue/reverse" appear only for the parts of 2026-12-07-after-hours-to-open-history that passed;
// everything else says "No tested edge" with the history's N in 100 as context. No advice, sizing or orders.
import { readWithin } from "@/components/client-watch";
import { failedWords } from "@/lib/deadline";
import { useEffect, useMemo, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { loadAfterHoursFn, type AfterHoursLoad, type AfterHoursView } from "@/lib/after-hours.functions";
import { afterHoursResults } from "@/lib/after-hours-results";
import {
  ARMS,
  BAND_WORDS,
  bandOf,
  chipText,
  clockAt,
  FORWARD_ID,
  HISTORY_ID,
  isThin,
  multipleText,
  nIn100,
  SLOT_WORDS,
  sortRows,
  thinText,
  volumeMultiple,
  type AhRow,
  type ArmId,
} from "@/lib/after-hours";
import { entryOpenCloseResults } from "@/lib/entry-open-close-results";
import { ALERT_KIND_WORDS, kindOn } from "@/lib/board";
import { KINDS_EVENT, readKinds, setKind } from "@/components/alerts-poller";
import type { LivePrice } from "@/lib/use-live-prices";
import { Panel, PanelHeader } from "@/components/ui/panel";
import { Fold } from "@/components/ui/fold";
import { Boxed } from "@/components/ui/page-views";
import { Pill } from "@/components/ui/pill";
import { fmtSignedPct as signedPct } from "@/components/ui/format";

export const AH_EVERY_MS = 5 * 60_000;
const dash = "–";
const num = (x: number | null | undefined): x is number => x != null && Number.isFinite(x);
// Signed percent: true minus, no sign on a move that rounds to zero (it read "DAX −0.0%").
const signed = (x: number | null | undefined, d = 1) => signedPct(x, d, dash);
const tone = (x: number | null | undefined) => (!num(x) ? "text-muted" : x > 0 ? "text-up" : x < 0 ? "text-down" : "text-muted");
const price = (x: number | null | undefined) => (!num(x) ? dash : x < 10 ? x.toFixed(2) : x.toLocaleString("en-US", { maximumFractionDigits: 2, minimumFractionDigits: 2 }));
const etTime = (ms: number | null | undefined) => (num(ms) ? `${new Date(ms).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone: "America/New_York" })} ET` : dash);
const ago = (iso: string | null | undefined, now: number) => {
  const t = iso ? Date.parse(iso) : NaN;
  if (!Number.isFinite(t)) return dash;
  const m = Math.max(0, Math.round((now - t) / 60_000));
  return m < 60 ? `${m} min ago` : m < 48 * 60 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} d ago`;
};
const LIST_WORDS: Record<string, string> = { board: "Today's board", explosive: "Explosive", under10: "Under $10", largest: "500 largest" };

// ------------------------------------------------------------------ one shared read, at most every five minutes

let memo: { at: number; p: Promise<AfterHoursLoad> } | null = null;
export function useAfterHours(): { load: AfterHoursLoad | null; loading: boolean } {
  const fetchIt = useServerFn(loadAfterHoursFn);
  const [state, setState] = useState<{ load: AfterHoursLoad | null; loading: boolean }>({ load: null, loading: true });
  useEffect(() => {
    let live = true;
    const pull = () => {
      if (!memo || Date.now() - memo.at >= AH_EVERY_MS) memo = { at: Date.now(), p: readWithin(fetchIt(), "After hours").catch((e: unknown) => ({ view: null, tally: null, unavailable: failedWords(e, "The database did not answer.") })) };
      memo.p.then((load) => live && setState({ load, loading: false }));
    };
    pull();
    const id = window.setInterval(pull, AH_EVERY_MS);
    return () => {
      live = false;
      window.clearInterval(id);
    };
  }, [fetchIt]);
  return state;
}

/** Whether the stored view is about the session still to open (not shown once that session has opened). */
export function viewIsCurrent(view: AfterHoursView | null, now: number): boolean {
  if (!view) return false;
  const c = clockAt(now);
  return view.d === c.d && c.phase !== "regular";
}

export function useAfterHoursMap(): Map<string, AhRow> | null {
  const { load } = useAfterHours();
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 60_000);
    return () => window.clearInterval(id);
  }, []);
  return useMemo(() => (load?.view && viewIsCurrent(load.view, now) ? new Map(load.view.rows.map((r) => [r.s, r])) : null), [load, now]);
}

// ------------------------------------------------------------------ what the history test lets the page say

type Read = { words: string; tested: boolean; title: string };

function armFor(signal: "ah" | "ext", band: ReturnType<typeof bandOf>): (typeof afterHoursResults.arms)[number] | null {
  if (!band || band === "quiet") return null;
  return afterHoursResults.arms.find((a) => a.id === (`${signal}-${band}` as ArmId)) ?? null;
}

/** The row's "after the open" reading: a passing arm's direction, else "No tested edge" with the history's N in 100. */
export function readFor(r: AhRow): Read {
  const signal = r.leg === "pre" ? "ext" : "ah";
  const band = bandOf(r.mult);
  const arm = armFor(signal, band);
  if (!arm) return { words: "Untested", tested: false, title: "Moves under 1x the usual daily move, or with no usual move stored, are in no tested group." };
  if (arm.verdict === "continuation" || arm.verdict === "reversal")
    return { words: arm.verdict === "continuation" ? "Tends to continue (tested)" : "Tends to reverse (tested)", tested: true, title: `${arm.label}: ${arm.verdict} in ${HISTORY_ID} (excess ${signed(arm.e, 2)} a stock-day, t ${arm.t?.toFixed(2) ?? dash}). History, not a promise.` };
  const side = r.move >= 0 ? "up" : "down";
  const d = afterHoursResults.descriptive.find((x) => x.signal === signal && x.band === band && x.side === side);
  return { words: `No tested edge · went on ${nIn100(d?.sessionSame ?? null, d?.n ?? 0)}`, tested: false, title: `${arm.label}: "${arm.verdict}" in ${HISTORY_ID}. On ${d?.n.toLocaleString("en-US") ?? dash} past stock-days in this band moving ${side}, the session after the open went the same way ${nIn100(d?.sessionSame ?? null, d?.n ?? 0)} — context, not a forecast.` };
}

/** The opening-gap reading for a signal: carried (tested) or not. */
function gapWords(signal: "ah" | "ext"): string {
  const g = afterHoursResults.gap.find((x) => x.signal === signal);
  if (!g) return "Untested";
  return g.carried ? `carried into the open: about ${num(g.b) ? Math.round(g.b * 100) : dash}% of the move on average (tested)` : `not carried by the test's rule (b ${num(g.b) ? g.b.toFixed(2) : dash})`;
}

// ------------------------------------------------------------------ chips

/** The after-hours chip for a row of the Explosive, Under $10 or board tables; nothing when there is no reading. */
export function AfterHoursChip({ symbol, map }: { symbol: string; map?: Map<string, AhRow> | null }) {
  const own = useAfterHoursMap();
  const m = map === undefined ? own : map;
  const r = m?.get(symbol.toUpperCase());
  if (!r) return null;
  const read = readFor(r);
  return (
    <span className={`mt-0.5 inline-block rounded px-1 text-[10px] ${r.mult != null && Math.abs(r.mult) >= 2.5 ? "bg-primary/10 text-primary" : "text-muted"}`} title={`${thinText(r)}. Read ${etTime(r.lastAt)} against the ${price(r.ref)} close. ${read.title}`}>
      {chipText(r)}
      {isThin(r) ? " · thin" : ""}
    </span>
  );
}

// ------------------------------------------------------------------ alert switch

function AlertSwitch() {
  const [kinds, setKinds] = useState<{ on: Set<string>; off: Set<string> }>({ on: new Set(), off: new Set() });
  useEffect(() => {
    const read = () => setKinds(readKinds());
    read();
    window.addEventListener(KINDS_EVENT, read);
    return () => window.removeEventListener(KINDS_EVENT, read);
  }, []);
  return (
    <label className="flex min-h-9 items-center gap-1 text-xs" title="Browser notifications for starred stocks and holdings only; off by default.">
      <input type="checkbox" checked={kindOn("after-hours-mover", kinds.on, kinds.off)} onChange={(e) => setKind("after-hours-mover", e.target.checked)} /> Alert: {ALERT_KIND_WORDS["after-hours-mover"]}
    </label>
  );
}

// ------------------------------------------------------------------ the session lead's block

type SortKey = "mult" | "move" | "volume" | "symbol";

/**
 * The after-hours block for the Live tab's session lead (after hours, overnight and pre-market). `prices` are the
 * tab's live feed; when it has a newer index-futures price than the collector's, the implied open uses it.
 */
export function AfterHoursLead({ now, prices }: { now: number; prices?: ReadonlyMap<string, LivePrice> }) {
  const { load, loading } = useAfterHours();
  return <AfterHoursLeadView now={now} prices={prices} load={load} loading={loading} />;
}

/** The block itself, given the loaded view (separate so it can be rendered from a fixture). */
export function AfterHoursLeadView({ now, prices, load, loading }: { now: number; prices?: ReadonlyMap<string, LivePrice>; load: AfterHoursLoad | null; loading: boolean }) {
  const view = load?.view ?? null;
  const current = viewIsCurrent(view, now);
  const c = clockAt(now);
  const [sort, setSort] = useState<{ key: SortKey; dir: 1 | -1 }>({ key: "mult", dir: -1 });
  const [list, setList] = useState<string>("all");
  const [min, setMin] = useState<number>(0);
  const rows = useMemo(() => {
    if (!view || !current) return [] as AhRow[];
    const inList = (s: string) => list === "all" || (view.lists[s] ?? []).includes(list);
    return sortRows(view.rows.filter((r) => inList(r.s) && (min === 0 || (r.mult != null && Math.abs(r.mult) >= min))), sort.key, sort.dir);
  }, [view, current, list, min, sort]);
  const th = (key: SortKey, label: string, right = true) => (
    <th className={`px-2 py-1 font-medium ${right ? "text-right" : ""}`}>
      <button type="button" className={`min-h-8 ${sort.key === key ? "text-primary" : ""}`} onClick={() => setSort((s) => ({ key, dir: s.key === key ? (s.dir === -1 ? 1 : -1) : -1 }))} aria-label={`Sort by ${label}`}>
        {label}
        {sort.key === key ? (sort.dir === -1 ? " ↓" : " ↑") : ""}
      </button>
    </th>
  );
  const fut = (id: string) => {
    const b = view?.backdrop.find((x) => x.id === id) ?? null;
    const live = prices?.get(id);
    const newer = live && num(live.price) && num(live.asOf) && (!num(b?.lastAt) || live.asOf! > b!.lastAt!);
    return { ref: b?.ref ?? null, last: newer ? live!.price : (b?.last ?? null), at: newer ? live!.asOf : (b?.lastAt ?? null), source: newer ? "live feed" : "collector" };
  };
  const implied = (fund: "SPY" | "QQQ") => {
    const imp = view?.implied[fund];
    const f = fut(fund === "SPY" ? "ES=F" : "NQ=F");
    const move = num(f.ref) && num(f.last) && f.ref > 0 ? f.last / f.ref - 1 : null;
    const px = num(imp?.close) && num(move) ? imp!.close! * (1 + move) : null;
    return { close: imp?.close ?? null, move, px, at: f.at, source: f.source };
  };
  const shownN = 40;
  const legWord = c.phase === "pre" ? "pre-market" : "after hours";
  return (
    <div className="border-t border-border">
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1 px-4 pt-2 sm:px-5">
        <p className="text-xs font-semibold uppercase tracking-wider text-muted">After hours and pre-market for {c.d}</p>
        <p className="text-xs text-muted">
          {loading ? "Loading…" : !view ? (load?.unavailable ?? "– Not read yet: the collector reads from 16:00 to 20:00 and 04:00 to 09:30 New York time.") : !current ? `– Newest read is for ${view.d}; the next read starts at ${c.phase === "regular" ? "the close" : "04:00 or 16:00"} New York time.` : `Read ${ago(view.at, now)}: ${view.read} of ${view.asked} stocks answered, ${view.rows.length} traded since the ${view.p} close. Yahoo five-minute bars${view.iex.connected ? `; IEX volume for ${view.iex.read}` : "; IEX not connected"}.${view.snapshots.length ? ` Snapshots kept: ${view.snapshots.map((s) => SLOT_WORDS[s as keyof typeof SLOT_WORDS] ?? s).join(", ")}.` : ""}`}
        </p>
      </div>
      {current && view ? (
        <>
          <div className="grid gap-px bg-border sm:grid-cols-2">
            <div className="bg-surface px-4 py-2 sm:px-5">
              <p className="text-xs font-semibold uppercase tracking-wider text-muted">Futures-implied open (arithmetic)</p>
              <ul className="mt-1 space-y-0.5 text-sm">
                {(["SPY", "QQQ"] as const).map((f) => {
                  const x = implied(f);
                  return (
                    <li key={f} className="flex flex-wrap gap-x-2" title={`${f}'s ${view.p} close moved by ${f === "SPY" ? "S&P 500" : "Nasdaq 100"} futures since that close (${x.source}, ${etTime(x.at)}). Not a forecast: the fund's own opening print can differ.`}>
                      <span className="w-12 font-mono">{f}</span>
                      <span className="tabular-nums">{price(x.px)}</span>
                      <span className={`tabular-nums ${tone(x.move)}`}>{signed(x.move, 2)}</span>
                      <span className="text-muted">from {price(x.close)}</span>
                    </li>
                  );
                })}
              </ul>
            </div>
            <div className="bg-surface px-4 py-2 sm:px-5">
              <p className="text-xs font-semibold uppercase tracking-wider text-muted">Overnight backdrop</p>
              <ul className="mt-1 flex flex-wrap gap-x-3 gap-y-0.5 text-sm">
                {view.backdrop.map((b) => {
                  const f = b.basis === "since 16:00" ? fut(b.id) : null;
                  const move = f && num(f.ref) && num(f.last) && f.ref > 0 ? f.last / f.ref - 1 : b.move;
                  return (
                    <li key={b.id} title={`${b.label}: ${b.basis === "since 16:00" ? `since the ${view.p} close` : "its own day's change"} · ${etTime(f?.at ?? b.lastAt)}`}>
                      <span className="text-muted">{b.label}</span> <span className={`tabular-nums ${tone(move)}`}>{signed(move)}</span>
                    </li>
                  );
                })}
              </ul>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2 px-4 py-2 text-xs sm:px-5">
            <label className="flex items-center gap-1">
              List
              <select value={list} onChange={(e) => setList(e.target.value)} className="min-h-8 rounded border border-border bg-surface px-1">
                <option value="all">All</option>
                {Object.entries(LIST_WORDS).map(([k, w]) => (
                  <option key={k} value={k}>{w}</option>
                ))}
              </select>
            </label>
            <label className="flex items-center gap-1">
              Size
              <select value={min} onChange={(e) => setMin(Number(e.target.value))} className="min-h-8 rounded border border-border bg-surface px-1">
                <option value={0}>Any</option>
                <option value={1}>1x usual or more</option>
                <option value={2.5}>2.5x usual or more</option>
                <option value={4}>4x usual or more</option>
              </select>
            </label>
            <AlertSwitch />
          </div>
          <Boxed label="After hours and pre-market movers" max={56} className="overflow-x-auto">
            <table className="w-full min-w-[640px] text-sm">
              <thead className="text-left text-[11px] uppercase tracking-wider text-muted">
                <tr>
                  {th("symbol", "Stock", false)}
                  <th className="px-2 py-1 text-right font-medium">Ext. price</th>
                  {th("move", `Since ${view.p} close`)}
                  {th("mult", "x usual move")}
                  {th("volume", "IEX vol. vs usual")}
                  <th className="px-2 py-1 font-medium">How thin</th>
                  <th className="px-2 py-1 font-medium">Why</th>
                  <th className="px-2 py-1 font-medium">After the open</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {rows.length ? (
                  rows.slice(0, shownN).map((r) => {
                    const read = readFor(r);
                    const vm = volumeMultiple(r);
                    return (
                      <tr key={r.s}>
                        <td className="px-2 py-1 font-mono">{r.s}<span className="ml-1 text-[10px] text-muted">{r.leg === "pre" ? "pre" : "post"}</span></td>
                        <td className="px-2 py-1 text-right tabular-nums" title={`Last extended five-minute close at ${etTime(r.lastAt)}`}>{price(r.last)}</td>
                        <td className={`px-2 py-1 text-right tabular-nums ${tone(r.move)}`} title={r.postMove != null && r.leg === "pre" ? `After hours alone: ${signed(r.postMove)}` : undefined}>{signed(r.move)}</td>
                        <td className="px-2 py-1 text-right tabular-nums" title={r.usual != null ? `Usual daily move ${signed(r.usual)} (stored sessions)` : "No usual move stored"}>{num(r.mult) ? `${r.mult < 0 && Number(Math.abs(r.mult).toFixed(1)) !== 0 ? "−" : ""}${Math.abs(r.mult).toFixed(1)}x` : dash}</td>
                        <td className="px-2 py-1 text-right tabular-nums" title={r.iex ? `IEX ${r.iex.v.toLocaleString("en-US")} shares; usual ${num(r.usualIexV) ? Math.round(r.usualIexV).toLocaleString("en-US") : "– (still being stored)"}` : "No IEX read"}>{num(vm) ? multipleText(vm) : <span className="text-xs text-muted">{r.iex ? "usual still being stored" : "no IEX read"}</span>}</td>
                        <td className={`px-2 py-1 text-xs ${isThin(r) ? "text-down" : "text-muted"}`}>{thinText(r)}</td>
                        <td className="px-2 py-1 text-xs">{r.reason ?? <span className="text-muted" title="The reasons read are earnings times from the catalyst store and Nasdaq Trader halts; headlines are not matched here.">no earnings or halt on file</span>}</td>
                        <td className={`px-2 py-1 text-xs ${read.tested ? "text-primary" : "text-muted"}`} title={read.title}>{read.words}</td>
                      </tr>
                    );
                  })
                ) : (
                  <tr><td colSpan={8} className="px-4 py-2 text-muted sm:px-5">– No stock on this list has traded {legWord} yet.</td></tr>
                )}
              </tbody>
            </table>
            {rows.length > shownN ? <p className="px-4 py-1 text-xs text-muted sm:px-5">First {shownN} of {rows.length} shown; sort or filter to see others.</p> : null}
          </Boxed>
        </>
      ) : null}
      <Fold summary="How after-hours moves are read and tested" hint="method, sources, verdicts">
        <MethodText view={view} tally={load?.tally ?? null} />
      </Fold>
    </div>
  );
}

function MethodText({ view, tally }: { view: AfterHoursView | null; tally: AfterHoursLoad["tally"] }) {
  const r = afterHoursResults;
  const oc = entryOpenCloseResults.groups.find((g) => g.id === "stocks" || /single stocks/i.test(g.label));
  return (
    <div className="space-y-2 text-muted">
      <p><strong className="text-fg">Tested on history ({HISTORY_ID}): {r.verdict}.</strong> {r.headline}</p>
      <p>The opening gap: the 20:00 move was {gapWords("ah")}; the 09:25 move was {gapWords("ext")}.</p>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[520px] text-xs">
          <thead className="text-left uppercase tracking-wider">
            <tr><th className="py-1 pr-2 font-medium">Group</th><th className="py-1 pr-2 text-right font-medium">Stock-days</th><th className="py-1 pr-2 text-right font-medium">Excess a day</th><th className="py-1 pr-2 text-right font-medium">t</th><th className="py-1 pr-2 text-right font-medium">Halves</th><th className="py-1 pr-2 font-medium">Verdict</th></tr>
          </thead>
          <tbody>
            {r.arms.map((a) => (
              <tr key={a.id}>
                <td className="py-0.5 pr-2">{a.label}</td>
                <td className="py-0.5 pr-2 text-right tabular-nums">{a.members.toLocaleString("en-US")}</td>
                <td className="py-0.5 pr-2 text-right tabular-nums">{signed(a.e, 2)}</td>
                <td className="py-0.5 pr-2 text-right tabular-nums">{num(a.t) ? a.t.toFixed(2) : dash}</td>
                <td className="py-0.5 pr-2 text-right tabular-nums">{signed(a.firstHalf, 2)} / {signed(a.secondHalf, 2)}</td>
                <td className="py-0.5 pr-2">{a.verdict}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p>
        Excess = the session from 09:30 to 16:00 in the direction of the move, minus the average stock's session that day; judged by month (monthly-block t), both halves, Benjamini-Hochberg across the ten groups, a placebo with the moves shuffled across each stock's own dates, and after costs. History span {r.span.from ?? dash} to {r.span.to ?? dash}, {r.stocks.read} of {r.stocks.asked} stocks read. "Went on N in 100" in the table is how often the session after the open went the same way in that band: context, not a forecast.
      </p>
      <p>Earlier test, quoted as it is (2026-12-02-entry-open-or-close, file verdict "did not pass"): {oc?.plain ?? entryOpenCloseResults.headline}</p>
      <p>
        Sources: Yahoo's spark feed with the extended sessions (five-minute closes, no volume), read by the site's collector about every 30 minutes from the close to 20:00 and from 04:00 to the open; IEX volume and trade counts from Alpaca's free feed (IEX trades 08:00-17:00 only, a small share of all volume) where connected; the usual daily move from the site's stored sessions; earnings times from the catalyst store; halts from Nasdaq Trader's feed as the site stores it. Nothing free carries single stocks between 20:00 and 04:00, so the overnight read is the index futures, coins and the Asia and Europe indexes. Yahoo's quote endpoint (post- and pre-market price fields) refuses this site (401), so it is not used. "Thin" means under six five-minute bars with a trade or under ten IEX trades: one small trade can sit far from where the stock opens.
      </p>
      <p>
        Forward record ({FORWARD_ID}): the 20:00 and 09:25 snapshots are written before each open and graded after the close.{" "}
        {tally ? `${tally.sessions} sessions graded (${tally.stockDays.toLocaleString("en-US")} stock-days, ${tally.firstSession ?? dash} to ${tally.lastSession ?? dash}); ${tally.status}.` : "No session graded yet; filling in."}
        {view ? ` Newest read ${view.at.slice(0, 16).replace("T", " ")} UTC${view.yahooNote ? `; ${view.yahooNote}` : ""}${view.iex.note ? `; IEX: ${view.iex.note}` : ""}.` : ""}
      </p>
      <p>Bands: {Object.entries(BAND_WORDS).map(([k, w]) => `${k} ${w}`).join(", ")} of the stock's usual daily move. {ARMS.length} groups tested. Nothing here is a pick, an order or advice.</p>
    </div>
  );
}

// ------------------------------------------------------------------ the stock page

export function StockAfterHoursCard({ symbol }: { symbol: string }) {
  const { load, loading } = useAfterHours();
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 60_000);
    return () => window.clearInterval(id);
  }, []);
  const view = load?.view ?? null;
  const current = viewIsCurrent(view, now);
  const r = current ? (view?.rows.find((x) => x.s === symbol.toUpperCase()) ?? null) : null;
  const c = clockAt(now);
  if (!loading && !r && c.phase === "regular") return null;
  const read = r ? readFor(r) : null;
  return (
    <Panel label="After hours">
      <PanelHeader eyebrow={`For the ${c.d} open`} title={r ? chipText(r) : "After hours and pre-market"}>
        {loading ? "Loading…" : r ? `${thinText(r)} · read ${etTime(r.lastAt)} · ${ago(view?.at, now)}` : view && current ? `– No ${c.phase === "pre" ? "pre-market" : "after-hours"} trade read for ${symbol} since the ${view.p} close (or not on the site's lists).` : "– Not read yet for this session."}
      </PanelHeader>
      {r ? (
        <div className="flex flex-wrap gap-x-4 gap-y-1 px-4 pb-3 text-sm sm:px-5">
          <span>Close {price(r.ref)} → {price(r.last)} <span className={tone(r.move)}>{signed(r.move)}</span></span>
          {r.leg === "pre" && num(r.postMove) ? <span className="text-muted">after hours alone {signed(r.postMove)}</span> : null}
          <span className="text-muted">usual daily move {r.usual != null ? signed(r.usual) : dash}</span>
          {r.reason ? <Pill tone="accent">{r.reason}</Pill> : null}
          {read ? <span className={read.tested ? "text-primary" : "text-muted"} title={read.title}>After the open: {read.words}</span> : null}
        </div>
      ) : null}
      <Fold lazy summary="How this is read" hint="sources and tests" className="border-t border-border">
        <MethodText view={view} tally={load?.tally ?? null} />
      </Fold>
    </Panel>
  );
}

/** A stand-alone panel (for a page without the session lead). */
export function AfterHoursPanel({ prices }: { prices?: ReadonlyMap<string, LivePrice> }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 60_000);
    return () => window.clearInterval(id);
  }, []);
  return (
    <Panel label="After hours">
      <PanelHeader eyebrow="Before the open" title="After-hours and pre-market movers" lineage="live-price">
        Yahoo five-minute bars from the close to 20:00 and 04:00 to the open; IEX volume where read.
      </PanelHeader>
      <AfterHoursLead now={now} prices={prices} />
    </Panel>
  );
}
