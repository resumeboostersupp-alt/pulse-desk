import { SiteLink } from "@/components/ui/site-link";
import { marketLink } from "@/lib/go-event";
import { Fold } from "@/components/ui/fold";
import { Boxed, View } from "@/components/ui/page-views";
import { AnswerLine } from "@/components/ui/answer-line";
import { useEffect, useRef, useState } from "react";
import { CopyNote, useStoredRead } from "@/components/ui/stored-copy";
import { useUrlState } from "@/components/ui/use-url-state";
import { CsvButton } from "@/components/ui/csv-button";
import { useServerFn } from "@tanstack/react-start";
import { loadCompanyNews, type CompanyNews } from "@/lib/market.functions";
import { SPIKE_KINDS, SPIKE_MOVE, SPIKE_VOLUME } from "@/lib/volume";
import { loadSpikes, type SpikeItem, type SpikesResult } from "@/lib/volume.functions";
import { volumeResults } from "@/lib/volume-results";
import { StockFactsFor } from "@/components/stock-facts";
import { NowCell } from "@/components/ui/now-cell";
import { StockSignal, useSignalCells } from "@/components/signals-today";
import { MovedWithIt } from "@/components/moved-with";
import { noHeadline } from "@/lib/rise/beside-words";
import { SpikeExtras, SpikeFollowTable, useSpikeFollow } from "@/components/spikes-extra";
import type { SpikeFollowLoad } from "@/lib/daily-tabs.functions";
import { EmptyState, ErrorState, Skeleton } from "@/components/ui/states";
import { fmtSignedPct, toneOfText } from "@/components/ui/format";
import { lineageNote } from "@/lib/lineage";
import { SessionAsOf } from "@/components/ui/session-as-of";

const signed = (x: number, d = 1) => fmtSignedPct(x, d);
const share = (x: number) => `${Math.round(x * 100)}%`;
/** Shares or dollars in short form: 1.2M, 340K, $4.5B. "–" when unknown. */
const short = (x: number | null | undefined, money = false) => {
  if (x == null || !Number.isFinite(x) || x <= 0) return "–";
  const [d, unit] = x >= 1e9 ? [1e9, "B"] : x >= 1e6 ? [1e6, "M"] : x >= 1e3 ? [1e3, "K"] : [1, ""];
  return `${money ? "$" : ""}${(x / d).toFixed(x / d >= 100 ? 0 : 1)}${unit}`;
};
const capText = (cap: number) => (cap >= 1000 ? `$${(cap / 1000).toFixed(0)}B` : cap ? `$${cap}M` : "");

/** How often a day of this kind still held half its move, pooled over both halves of the scored history. */
function keptRate(id: string, sessions: number): { rate: number; n: number } | null {
  const h = volumeResults.rows.find((row) => row.id === id)?.horizons.find((x) => x.sessions === sessions);
  if (!h) return null;
  const n = h.first.n + h.second.n;
  return n ? { rate: (h.first.kept * h.first.n + h.second.kept * h.second.n) / n, n } : null;
}

function SpikeCard({ item, day, onOpen, studyFloor, follow, read }: { item: SpikeItem; day: string | null; onOpen: (pick: { symbol: string; name: string }) => void; studyFloor: number | null; follow: SpikeFollowLoad | null; read: ReturnType<typeof useSignalCells> }) {
  const fetchNews = useServerFn(loadCompanyNews);
  const [news, setNews] = useState<CompanyNews | null | "loading" | "failed">(null);
  // Each headline request gets a number; a reply to an older request, or one that lands after the card is gone or
  // the headlines were closed, is dropped.
  const asked = useRef(0);
  useEffect(() => () => {
    asked.current = -1;
  }, []);
  const up = item.ret1 >= 0;
  const main = up ? "up" : "down";
  const week = keptRate(main, 5);
  const month = keptRate(main, 20);
  // The history rates were scored on the 400 largest stocks; a smaller stock is outside what they describe.
  const large = studyFloor != null && item.cap >= studyFloor;
  const where = item.closeAt >= 0.75 ? "closed near the day's high" : item.closeAt <= 0.25 ? "closed near the day's low" : item.closeAt < 0.5 ? "closed in the lower half of the day's range" : "closed in the upper half of the day's range";
  // Every kind of day this one counts as, in the scored history's own words. An unknown id is shown as stored.
  const kinds = (item.kinds ?? []).map((id) => SPIKE_KINDS.find((k) => k.id === id) ?? { id, label: id, blurb: "A kind this page has no description for." });
  const why = () => {
    const ticket = ++asked.current;
    if (news) return setNews(null);
    setNews("loading");
    fetchNews({ data: { symbol: item.symbol } })
      .then((got) => ticket === asked.current && setNews(got))
      .catch(() => ticket === asked.current && setNews("failed"));
  };
  return (
    <li className="border-b border-border lg:border-r">
      <div className="px-4 py-3">
        <div className="flex items-start justify-between gap-3">
          {/* tabs2 B: a real link (a new tab or a copied address works), opening the same market page as before. */}
          <SiteLink to={marketLink(item.symbol, item.name)} title={`Open ${item.symbol}'s page`} className="min-w-0 text-left no-underline hover:text-primary">
            <span className="font-mono text-sm font-medium">{item.symbol}</span>
            <span className="ml-2 text-sm">{item.name}</span>
            <span className="mt-0.5 block text-[11px] text-muted">{item.sector}{item.cap ? ` · ${capText(item.cap)}` : ""}</span>
          </SiteLink>
          <span className="shrink-0 text-right">
            <span className={`block font-mono text-xl ${toneOfText(signed(item.ret1), "")}`} data-fig={`spikes|rows[symbol=${item.symbol}].ret1`} data-fig-scale="100">{signed(item.ret1)}</span>
            <span className="block font-mono text-[11px] text-muted">{Number.isFinite(item.volumeRatio) ? `${item.volumeRatio.toFixed(1)}×` : "–"} usual volume</span>
            <span className="block font-mono text-[11px] text-muted" title="Shares traded that day, against the average of the 20 sessions before; and that day's dollar volume (shares × close)">
              {short(item.volume)} vs {short(item.avgVolume)} avg · {short(item.volume != null && Number.isFinite(item.close) ? item.volume * item.close : null, true)}
            </span>
            <span className="block font-mono text-[11px] text-muted">closed at <span data-fig={`spikes|rows[symbol=${item.symbol}].close`}>{Number.isFinite(item.close) ? `$${item.close.toFixed(item.close < 2 ? 3 : 2)}` : "–"}</span></span>
            <NowCell id={item.symbol} inline className="block" />
          </span>
        </div>
        {/* tabs11: the stock's one BUY or NOT A BUY (the same as its Screener row and market page); a heavy-volume day is not a reading. */}
        <div className="mt-1.5"><StockSignal symbol={item.symbol} read={read} page={false} /></div>
        <p className="mt-2 text-xs text-muted">
          {Number.isFinite(item.z) ? `${Math.abs(item.z).toFixed(1)} times its usual daily move, and it ${where}.` : `It ${where}.`}
          {week && month
            ? large
              ? ` Among large stocks, of ${week.n.toLocaleString("en-US")} ${up ? "jumps" : "drops"} like this, ${share(week.rate)} still held at least half the move a week later and ${share(month.rate)} a month later.`
              : " A smaller company: the history rates (large stocks only) do not describe it."
            : ""}
        </p>
        {kinds.length > 0 && (
          <ul className="mt-2 space-y-0.5 text-xs">
            {kinds.map((kind) => (
              <li key={kind.id}>
                <span className="font-medium">{kind.label}.</span> <span className="text-muted">{kind.blurb}</span>
              </li>
            ))}
          </ul>
        )}
        {item.next && (
          <p className="mt-1 text-xs">
            <span className="text-muted">Day 2 ({item.next.day}): </span>
            <span className={`font-mono ${toneOfText(signed(item.next.ret1))}`}>{signed(item.next.ret1)}</span>
          </p>
        )}
        <SpikeExtras item={item} follow={follow} />
        <StockFactsFor symbol={item.symbol} className="mt-2" />
        <button type="button" onClick={why} aria-expanded={!!news} className="mt-2 text-xs text-primary hover:underline">
          {news ? "Hide this" : up ? "Why? Headlines and the stocks that moved with it" : "Why? Show the headlines"}
        </button>
        {news && up && <div className="mt-2"><MovedWithIt symbol={item.symbol} day={day} /></div>}
        {news === "loading" && <p className="mt-2 text-xs text-muted">Loading headlines…</p>}
        {news === "failed" && <p className="mt-2 text-xs text-down">The headlines did not load.</p>}
        {news && typeof news === "object" && (
          <div className="mt-2">
            {news.headlines.length === 0 && <p className="text-xs text-muted">{noHeadline(item.symbol, up)}</p>}
            <ul className="space-y-1.5">
              {news.headlines.slice(0, 5).map((h) => (
                <li key={h.url} className="text-xs">
                  <a href={h.url} target="_blank" rel="noreferrer" className="hover:text-primary hover:underline">{h.title}</a>
                </li>
              ))}
            </ul>
            {news.headlines.length > 0 && <p className="mt-1.5 text-[11px] text-muted">These are the recent headlines for the company, not a finding about the cause. Whether a headline makes a move last has not been scored here.</p>}
          </div>
        )}
      </div>
    </li>
  );
}


/** tabs21: the answer line's height on a phone (about 287 px measured) and from the small width up, held while it is read. */
export const SPIKES_ANSWER_HOLD = "min-h-[18rem] sm:min-h-[12.5rem]";

export function SpikesPanel({ onOpen }: { onOpen: (pick: { symbol: string; name: string }) => void }) {
  const fetchSpikes = useServerFn(loadSpikes);
  // Stocks round 5: the last list drawn in this browser shows at once, marked with its time, until the fresh one lands.
  const stored = useStoredRead<SpikesResult>("spikes", () => fetchSpikes().catch((): SpikesResult => ({ day: null, checked: 0, rows: [], unavailable: "The list did not load." })), (got) => !!got.day && !got.unavailable);
  const result = stored.value;
  const [more, setMore] = useState(false);
  const [allPrevious, setAllPrevious] = useState(false);
  const follow = useSpikeFollow();
  // Filters and sort for the list (display only; the stored list is not changed).
  // Kept in the address (stocks round 5): ?side=up&close=strong&band=large&order=move reopens the same list.
  const [side, setSide] = useUrlState("side", ["all", "up", "down"] as const, "all");
  const [close, setClose] = useUrlState("close", ["all", "strong", "faded"] as const, "all");
  const [band, setBand] = useUrlState("band", ["all", "large", "mid", "small"] as const, "all");
  const [order, setOrder] = useUrlState("order", ["volume", "move", "size"] as const, "volume");
  const allRows = result?.rows ?? [];
  const read = useSignalCells(allRows.map((r) => r.symbol));
  const rows = allRows
    .filter((r) => side === "all" || (side === "up" ? r.ret1 >= 0 : r.ret1 < 0))
    .filter((r) => close === "all" || (close === "strong" ? (r.ret1 >= 0 ? r.closeAt >= 0.75 : r.closeAt <= 0.25) : r.ret1 >= 0 ? r.closeAt < 0.5 : r.closeAt > 0.5))
    .filter((r) => band === "all" || (band === "large" ? r.cap >= 10_000 : band === "mid" ? r.cap >= 2_000 && r.cap < 10_000 : r.cap < 2_000))
    .sort((a, b) => (order === "move" ? Math.abs(b.z) - Math.abs(a.z) : order === "size" ? b.cap - a.cap : b.volumeRatio - a.volumeRatio));
  const chip = (on: boolean) => `min-h-9 shrink-0 rounded-full border px-2.5 text-xs ${on ? "border-primary text-primary" : "border-border text-muted"}`;
  const same = volumeResults.heldSameSize;
  const sameHolds = same.some((row) => row.horizons.some((h) => h.holds));
  const carries = volumeResults.rows.filter((row) => ["up", "down"].includes(row.id)).some((row) => row.horizons.some((h) => h.verdict === "carries on"));
  const closeMatters = (() => {
    const pooled = (id: string) => keptRate(id, 5)?.rate ?? 0;
    return Math.abs(pooled("up-strong") - pooled("up-faded")) >= 0.05;
  })();
  // The lead (tabs upgrade 2026-12-07): how many, which way, the biggest, and what the history test says.
  const ups = allRows.filter((r) => r.ret1 >= 0).length;
  const biggest = [...allRows].sort((a, b) => b.volumeRatio - a.volumeRatio)[0];
  return (
    <div className="space-y-4">
      <View k="today" className="space-y-4">
      <CopyNote at={stored.copyAt} failed={stored.failed} />
      {/* tabs21: the answer line's room is held while the list is read, and the list holds a screen. The line landed
          above the list (303 px on a phone) and the list grew 247 to 5,436 px in one frame, so the list, the research fold
          and the Related links under it all moved (0.58-0.59 of layout shift on spikes/all, live check of 3b3698d7). */}
      {!result && <div aria-hidden="true" className={`rounded-xl border border-border bg-bg ${SPIKES_ANSWER_HOLD}`} data-spikes-answer-hold="" />}
      {result?.day && (
        <AnswerLine
          className={SPIKES_ANSWER_HOLD}
          trust={carries ? "passed" : "no edge"}
          sentence={
            biggest ? (
              <>
                {allRows.length} heavy-volume {allRows.length === 1 ? "day" : "days"} at the {result.day} close: {ups} up, {allRows.length - ups} down. Heaviest: {biggest.symbol} {signed(biggest.ret1)} on {Number.isFinite(biggest.volumeRatio) ? `${biggest.volumeRatio.toFixed(1)}×` : "–"} its usual volume.{" "}
                {carries ? "Some kinds of these days were followed by a further move the same way on history; see the table below." : `On ${volumeResults.names} large stocks' history, no kind of heavy-volume day was followed by a further move the same way, so none of these says where the price goes next.`}
              </>
            ) : (
              <>No stock met both tests (a move of {SPIKE_MOVE}× its usual on {SPIKE_VOLUME}× its usual volume) at the {result.day} close.</>
            )
          }
          source={`The daily scan of ${result.scanned != null ? result.scanned.toLocaleString("en-US") : "–"} US stocks (Yahoo daily volume); history test on ${volumeResults.names} large stocks, ${volumeResults.from} to ${volumeResults.to}`}
          asOf={`the ${result.day} close`}
        />
      )}
      <section className={`rounded-xl border border-primary/40 bg-surface ${result ? "" : "min-h-[100dvh]"}`}>
        <div className="border-b border-border px-4 py-3">
          <h2 className="text-sm font-medium" data-lineage="stock-close" title={lineageNote("stock-close")}>Heavy-volume days{result?.day ? `, ${result.day} session` : ""}</h2>
          <p className="text-xs text-muted">
            {result?.day ? <SessionAsOf day={result.day} className="mr-1" /> : null}
            Stocks that moved at least {SPIKE_MOVE} times their usual daily amount on at least {SPIKE_VOLUME} times their usual volume.
            {result?.day ? ` ${allRows.length} found among the ${result.checked} biggest movers of the ${result.scanned != null ? `${result.scanned.toLocaleString("en-US")} ` : ""}stocks scanned. Heaviest volume first.` : ""}
          </p>
        </div>
        {allRows.length > 0 && (
          <div className="flex gap-1.5 overflow-x-auto border-b border-border px-4 py-2" role="group" aria-label="Filter and sort">
            {([["all", "Up and down"], ["up", "Up"], ["down", "Down"]] as const).map(([v, label]) => <button key={v} type="button" onClick={() => setSide(v)} aria-pressed={side === v} className={chip(side === v)}>{label}</button>)}
            <span className="w-px shrink-0 bg-border" aria-hidden="true" />
            {([["all", "Any close"], ["strong", "Closed strong"], ["faded", "Faded"]] as const).map(([v, label]) => <button key={v} type="button" onClick={() => setClose(v)} aria-pressed={close === v} className={chip(close === v)}>{label}</button>)}
            <span className="w-px shrink-0 bg-border" aria-hidden="true" />
            {([["all", "Any size"], ["large", "$10B+"], ["mid", "$2–10B"], ["small", "Under $2B"]] as const).map(([v, label]) => <button key={v} type="button" onClick={() => setBand(v)} aria-pressed={band === v} className={chip(band === v)}>{label}</button>)}
            <span className="w-px shrink-0 bg-border" aria-hidden="true" />
            <select aria-label="Order" value={order} onChange={(e) => setOrder(e.target.value === "move" ? "move" : e.target.value === "size" ? "size" : "volume")} className="min-h-9 shrink-0 rounded-md border border-border bg-bg px-2 text-xs">
              <option value="volume">Heaviest volume</option>
              <option value="move">Biggest move</option>
              <option value="size">Largest company</option>
            </select>
            <CsvButton name={`volume-spikes-${result?.day ?? "list"}`} header={["symbol", "name", "sector", "market_value_musd", "close", "day_move", "times_usual_move", "times_usual_volume", "close_in_day_range", "kinds", "next_session_move"]} rows={rows.map((r) => [r.symbol, r.name, r.sector, r.cap, r.close, Number(r.ret1.toFixed(4)), Number(r.z.toFixed(2)), Number.isFinite(r.volumeRatio) ? Number(r.volumeRatio.toFixed(2)) : null, Number(r.closeAt.toFixed(2)), r.kinds.join(" "), r.next ? Number(r.next.ret1.toFixed(4)) : null])} />
          </div>
        )}
        {allRows.length > 0 && !rows.length && <p className="px-4 py-6 text-sm text-muted">None of the {allRows.length} matches those filters.</p>}
        {!result && <Skeleton rows={6} label="Loading the heavy-volume days" />}
        {result?.unavailable && <ErrorState className="m-4" title={`The list could not be read: ${result.unavailable}`} />}
        {result && !result.unavailable && !result.day && <EmptyState className="m-4" title="Nothing stored yet" reason="The list is built on the collector's next run after a session is scanned." />}
        {result?.day && !allRows.length && <p className="px-4 py-6 text-sm text-muted">No stock met both tests on that trading day.</p>}
        <Boxed label="Heavy-volume days" max={62}>
        <ul className="grid grid-cols-1 lg:grid-cols-2">
          {rows.slice(0, more ? 200 : 10).map((item) => (
            <SpikeCard key={item.symbol} item={item} day={result?.day ?? null} onOpen={onOpen} studyFloor={result?.studyFloor ?? null} follow={follow} read={read} />
          ))}
        </ul>
        </Boxed>
        {rows.length > 10 && (
          <button type="button" onClick={() => setMore((open) => !open)} className="w-full px-4 py-2 text-left text-xs text-primary hover:bg-surface-2">
            {more ? "Show the first 10" : `Show all ${rows.length}`}
          </button>
        )}
      </section>
      </View>

      <View k="previous" className="space-y-4">
      {result?.previous && result.previous.rows.length > 0 && (
        <section className="rounded-xl border border-border bg-surface">
          <div className="border-b border-border px-4 py-3">
            <h2 className="text-sm font-medium">The {result.previous.day} list, one session on</h2>
            <p className="text-xs text-muted">Each name's move on the spike day and over the next stored trading day, from the daily scan. A description of what happened, not a tested pattern: the table below is what was scored.</p>
          </div>
          <ul className="divide-y divide-border font-mono text-xs">
            {(allPrevious ? result.previous.rows : result.previous.rows.slice(0, 30)).map((r) => (
              <li key={r.symbol} className="flex items-center justify-between gap-3 px-4 py-2">
                <SiteLink to={marketLink(r.symbol, r.name)} title={`Open ${r.symbol}'s page`} className="min-w-0 truncate text-left no-underline hover:text-primary">{r.symbol} <span className="font-sans text-muted">{r.name}</span></SiteLink>
                <span className="shrink-0">
                  <span className={toneOfText(signed(r.ret1))}>{signed(r.ret1)}</span>
                  <span className="ml-2 text-muted">then</span>{" "}
                  <span className={r.next == null ? "text-muted" : toneOfText(signed(r.next.ret1))}>{r.next ? signed(r.next.ret1) : "–"}</span>
                </span>
              </li>
            ))}
          </ul>
          {result.previous.rows.length > 30 && (
            <button type="button" onClick={() => setAllPrevious((open) => !open)} className="w-full px-4 py-2 text-left text-xs text-primary hover:bg-surface-2">
              {allPrevious ? "Show the first 30" : `Showing 30 of ${result.previous.rows.length}: show all`}
            </button>
          )}
        </section>
      )}
      {result && !result.unavailable && !(result.previous && result.previous.rows.length > 0) && (
        <p className="rounded-xl border border-border bg-surface px-4 py-6 text-sm text-muted">
          No earlier list is stored yet. After the next trading session's scan, this view shows the {result.day ?? "latest"} list with each name's move one session on.
        </p>
      )}
      {result?.unavailable && <p className="rounded-xl border border-border bg-surface px-4 py-6 text-sm text-muted">{result.unavailable}</p>}
      </View>

      {/* Owner 2026-12-07 ("don't care about this stuff"): what stored spikes went on to do and the hold-or-fake study
          sit in one closed fold. */}
      <View k="research" className="space-y-4">
      <Fold summary="Research behind this tab" hint="what past spikes went on to do, and whether a spike holds" className="rounded-xl border border-border bg-surface">
        <div className="space-y-4">
      <SpikeFollowTable follow={follow} />

      <section className="rounded-xl border border-border bg-surface">
        <div className="border-b border-border px-4 py-3">
          <h2 className="text-sm font-medium">Will it hold, or is it a fake spike?</h2>
          <p className="text-xs text-muted">Nothing scored here tells a lasting move from a fake one on the day it happens.</p>
        </div>
        <div className="overflow-x-auto">
          <table className="first-frozen w-full text-left text-sm">
            <thead className="text-[11px] uppercase tracking-wider text-muted">
              <tr className="border-b border-border">
                <th className="px-4 py-2 font-medium">Kind of day</th>
                <th className="px-2 py-2 font-medium text-right">Cases</th>
                <th className="px-2 py-2 font-medium text-right">Held, a week on</th>
                <th className="px-2 py-2 font-medium text-right">Held, a month on</th>
                <th className="px-2 py-2 font-medium text-right">After, a week</th>
                <th className="px-2 py-2 font-medium text-right">After, a month</th>
                <th className="px-4 py-2 font-medium">Further move</th>
              </tr>
            </thead>
            <tbody className="font-mono text-xs">
              {SPIKE_KINDS.map((kind) => {
                const row = volumeResults.rows.find((r) => r.id === kind.id);
                const week = row?.horizons.find((h) => h.sessions === 5);
                const month = row?.horizons.find((h) => h.sessions === 20);
                if (!row || !week || !month) return null;
                const keptText = (id: string, s: number) => {
                  const kept = keptRate(id, s);
                  return kind.side === 0 || !kept ? "–" : share(kept.rate);
                };
                return (
                  <tr key={kind.id} className="border-t border-border">
                    <td className="px-4 py-2 font-sans">
                      {kind.label}
                      <span className="block text-[11px] text-muted">{kind.blurb}</span>
                    </td>
                    <td className="px-2 py-2 text-right">{(week.first.n + week.second.n).toLocaleString("en-US")}</td>
                    <td className="px-2 py-2 text-right">{keptText(kind.id, 5)}</td>
                    <td className="px-2 py-2 text-right">{keptText(kind.id, 20)}</td>
                    <td className="px-2 py-2 text-right">{signed(week.first.mean, 2)}, {signed(week.second.mean, 2)}</td>
                    <td className="px-2 py-2 text-right">{signed(month.first.mean, 2)}, {signed(month.second.mean, 2)}</td>
                    <td className={`px-4 py-2 font-sans ${week.verdict === "no pattern" && month.verdict === "no pattern" ? "text-muted" : "text-fg"}`}>{week.verdict === month.verdict ? week.verdict : `${week.verdict} (week), ${month.verdict} (month)`}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <Fold summary="How this works" hint="what was scored and what it found" className="border-t border-border">
        <p className="text-xs text-muted">
            Scored on {volumeResults.names} large stocks, {volumeResults.from} to {volumeResults.to}, in two halves split at {volumeResults.split}. "Held" means that at least half of the day's move was still there. "After" is the further move from the close, less the same stocks' ordinary move.
        </p>
        <ul className="mt-2 space-y-1.5 text-xs text-muted">
          <li className="text-fg">
            {sameHolds
              ? "Among moves of the same size, the ones on heavy volume held more often in both halves."
              : `Heavy volume does not make a move more likely to hold. Heavy-volume days hold more often in the table only because they are bigger moves, and half of a bigger move is easier to keep. Among moves of the same size (two to four times usual), ${same.map((row) => { const h = row.horizons.find((x) => x.sessions === 5); return h ? `${row.heavy === "up" ? "jumps" : "drops"} held ${share(h.second.heavy)} on heavy volume and ${share(h.second.quiet)} on ordinary volume` : ""; }).join(", and ")} in the recent half.`}
          </li>
          <li>{closeMatters ? "Where the stock closed in the day's range changed how often the move held." : "Where the stock closed in the day's range made no real difference: jumps that closed near the high and jumps that faded by the close held about equally often."}</li>
          <li>{carries ? "Some kinds of day were followed by a further move in the same direction in both halves." : "No kind of heavy-volume day was followed by a further move in the same direction in both halves. Buying after a jump, or selling after a drop, earned nothing extra."}</li>
          <li>So nothing scored here tells a lasting move from a fake one on the day it happens. What the table gives is the base rate: most big moves keep at least half their ground, and about one in four or five gives most of it back within a week.</li>
          <li>These are large companies that still exist, which leaves out the ones whose drops ended in failure. Re-run with <span className="font-mono">npm run backtest:volume</span>.</li>
        </ul>
        </Fold>
      </section>
        </div>
      </Fold>
      </View>
    </div>
  );
}
