// The "Under $10" page's context pieces: the filter bar, a stock's context lines, its place on the list, the options
// lean column and the flags still inside their 20 sessions. Everything here is display only: none of it feeds any
// list, rule, grade or verdict, and none of it has been tested as a sign of where a price goes.
import { SecHoldNote } from "@/components/source-hold";
import { PhoneList, PhoneFold } from "@/components/ui/phone-list";
import { useShowFirst } from "@/components/ui/show-first";
import { FIRST_ROWS } from "@/lib/show-first";
import { usePageView } from "@/components/ui/page-views";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { useServerFn } from "@tanstack/react-start";
import { loadCheapContextBoard, type CheapContextView, type ContextLoad } from "@/lib/cheap-context.functions";
import type { CheapBreakoutView } from "@/lib/cheap-breakout.functions";
import {
  activeFilters,
  contextLines,
  LEAN_WORDS,
  moveWords,
  NO_FILTERS,
  pct,
  RUN_HORIZON,
  RUN_MOVE,
  share,
  SHORT_HIGH,
  usd,
  type ContextRow,
  type Filters,
  type ListMove,
  type OptionsLean as ContextLean,
  type RunningFlag,
  type SortKey,
} from "@/lib/cheap-context";
import { OptionsLeanBadge, useOptionsLeanBadges } from "@/components/options-lean";
import { ATS_BASIS, FINRA_NOTICE, atsSentence } from "@/lib/outside/finra-ats";
import { SentimentCell, useSentimentBadges } from "@/components/sentiment";
import type { SentimentSet } from "@/lib/sentiment.functions";
import type { LeanEvidence, OptionsLean } from "@/lib/options-lean";
import { Pill } from "@/components/ui/pill";
import { Fold } from "@/components/ui/fold";
import { openOptionsRow } from "@/lib/options-focus";
import type { ExplodeSoFar } from "@/lib/cheap-breakout";
import { ExplodeCell, EXPLODE_NOTE } from "@/components/cheap-breakout";

export const OPTIONS_LEAN_LABEL = "Options lean — being tested, not used in any score";

/** Fetch the context once. */
export function useCheapContext(): ContextLoad | null | undefined {
  const fetchView = useServerFn(loadCheapContextBoard);
  const [load, setLoad] = useState<ContextLoad | null | undefined>(undefined);
  useEffect(() => {
    let alive = true;
    fetchView()
      .then((l) => alive && setLoad(l))
      .catch(() => alive && setLoad(null));
    return () => {
      alive = false;
    };
  }, [fetchView]);
  return load;
}

/** Everything a list on the page needs to show and filter its rows: one object passed down from the page. */
export type ContextKit = {
  view: CheapContextView | null;
  filters: Filters;
  sort: SortKey;
  compact: boolean;
  /** Leans from the shared options-lean reader (src/lib/options-lean.ts) when it has loaded; the page's own stored read otherwise. */
  leans: Record<string, OptionsLean> | null;
  evidence: LeanEvidence | null;
  /** How many of today's price lists each symbol is on (0, 1 or 2). */
  lists: Record<string, number>;
  /** The breakout checklist's stored figures (days to cover, chart rules), once loaded. */
  breakout?: CheapBreakoutView | null;
  /** Sentiment factors (options, media, short interest) from src/lib/sentiment.server.ts, once loaded. */
  sentiment?: SentimentSet | null;
};

/** The page's filter, sort and row-mode state, with the leans for every symbol the context knows. */
export function useContextKit(view: CheapContextView | null, symbols: string[]) {
  const [filters, setFilters] = useState<Filters>(NO_FILTERS);
  const [sort, setSort] = useState<SortKey>("rank");
  // nav2: in a sub-tab the tables open on one line a stock (summary first; untick for the full rows); "Everything",
  // the long view, opens on the full rows as before. The reader's own tick wins either way.
  const [picked, setCompact] = useState<boolean | null>(null);
  const pageView = usePageView(); // called on every render (debugall C2)
  const compact = picked ?? !pageView.all;
  const leanSet = useOptionsLeanBadges(symbols);
  const sentiment = useSentimentBadges(symbols);
  const lists = useMemo(() => {
    const out: Record<string, number> = {};
    for (const m of view?.moves ?? []) out[m.symbol] = (out[m.symbol] ?? 0) + 1;
    return out;
  }, [view]);
  // The lean filter reads the shared reader's word when it has loaded, so the column and the filter agree.
  const kitView = useMemo<CheapContextView | null>(() => {
    if (!view || !leanSet) return view;
    const rows: CheapContextView["rows"] = {};
    for (const [s, r] of Object.entries(view.rows)) {
      const l = leanSet.leans[s];
      rows[s] = l ? { ...r, lean: toContextLean(l) } : r;
    }
    return { ...view, rows };
  }, [view, leanSet]);
  const kit: ContextKit = { view: kitView, filters, sort, compact, leans: leanSet?.leans ?? null, evidence: leanSet?.evidence ?? null, lists, sentiment: sentiment ?? null };
  return { kit, setFilters, setSort, setCompact };
}

const toContextLean = (l: OptionsLean): ContextLean | null =>
  l.day == null || l.calls == null || l.puts == null
    ? null
    : { day: l.day, calls: l.calls, puts: l.puts, callShare: l.callShare, lean: l.word === "leans calls" ? "calls" : l.word === "leans puts" ? "puts" : l.word === "even" ? "even" : "thin" };

const SORTS: Array<[SortKey, string]> = [
  ["rank", "List place"],
  ["price", "Price, low first"],
  ["change", "20-session change"],
  ["dollarVolume", "Dollars traded a day"],
  ["short", "Short-sale share"],
  ["fromHigh", "Furthest below 52-week high"],
  ["shareGrowth", "Share count growth"],
  ["marketCap", "Market value, small first"],
];

function Select<T extends string>({ label, value, onChange, options }: { label: string; value: T; onChange: (v: T) => void; options: Array<[T, string]> }) {
  return (
    <label className="flex min-w-0 flex-col gap-0.5 text-xs text-muted">
      {label}
      <select value={value} onChange={(e) => onChange(e.target.value as T)} className="h-9 min-w-0 rounded-md border border-border bg-bg px-2 text-sm text-fg">
        {options.map(([v, text]) => (
          <option key={v} value={v}>
            {text}
          </option>
        ))}
      </select>
    </label>
  );
}

/** The filter bar: two columns on a phone, one row on a wide screen. */
export function ContextControls({ kit, setFilters, setSort, setCompact }: { kit: ContextKit } & Pick<ReturnType<typeof useContextKit>, "setFilters" | "setSort" | "setCompact">) {
  const f = kit.filters;
  const set = <K extends keyof Filters>(k: K) => (v: Filters[K]) => setFilters({ ...f, [k]: v });
  const n = activeFilters(f);
  return (
    <section className="rounded-xl border border-border bg-surface p-4" aria-label="Filter and sort the lists">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="text-base font-semibold">Filter and sort</h3>
        <div className="flex items-center gap-3 text-sm">
          <label className="flex min-h-9 items-center gap-2">
            <input type="checkbox" checked={kit.compact} onChange={(e) => setCompact(e.target.checked)} className="h-4 w-4" />
            One line a stock
          </label>
          {n > 0 && (
            <button type="button" onClick={() => setFilters(NO_FILTERS)} className="min-h-9 rounded-md border border-border px-2 text-xs">
              Clear {n} filter{n === 1 ? "" : "s"}
            </button>
          )}
        </div>
      </div>
      <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-8">
        <Select label="Price" value={f.band} onChange={set("band")} options={[["all", "Any"], ["1-3", "$1 to $3"], ["3-5", "$3 to $5"], ["5-10", "$5 to $10"]]} />
        <Select label="Sector" value={f.sector} onChange={set("sector")} options={[["all", "Any"], ...(kit.view?.sectors ?? []).map((s) => [s, s] as [string, string])]} />
        <Select label="Price lists" value={f.flag} onChange={set("flag")} options={[["all", "Any"], ["either", "On a price list today"], ["both", "On both price lists"]]} />
        <Select label="Volume, last 5 sessions" value={f.volume} onChange={set("volume")} options={[["all", "Any"], ["rising", "Rising"], ["falling", "Falling"]]} />
        <Select label="Dilution on file" value={f.dilution} onChange={set("dilution")} options={[["all", "Any"], ["seen", "Seen"], ["none seen", "None seen"]]} />
        <Select label="Short-sale share" value={f.short} onChange={set("short")} options={[["all", "Any"], ["high", `${Math.round(SHORT_HIGH * 100)}% or more`], ["low", `Under ${Math.round(SHORT_HIGH * 100)}%`]]} />
        <Select label="Options lean" value={f.lean} onChange={set("lean")} options={[["all", "Any"], ["calls", "Leans calls"], ["puts", "Leans puts"], ["even", "Even"], ["thin", "Too few contracts"]]} />
        <Select label="Sort" value={kit.sort} onChange={setSort} options={SORTS} />
      </div>
      <p className="mt-2 text-xs text-muted">
        Filters hide rows on every list below; a stock with no figure for a filter that is on is hidden too. "Dilution on file" is seen when a share offering paper (S-1, S-3, F-1, F-3 or a 424B prospectus) was filed in the last year or the share count rose {Math.round(0.2 * 100)}% or more; it describes filings and is not a tested signal. None of these columns is used by the lists' rules or their records.
      </p>
    </section>
  );
}

/** "#3, up 2, 4th session in a row" for the list column. */
export function RankCell({ move }: { move: ListMove | undefined }) {
  if (!move) return null;
  const w = moveWords(move);
  return (
    <span className="block whitespace-nowrap text-[10px] leading-tight" title={`${move.prevRank == null ? "Not on this list the session before" : `#${move.prevRank} the session before`}; on this list ${move.streak} session${move.streak === 1 ? "" : "s"} in a row.`}>
      <span className={w.tone === "up" ? "text-up" : w.tone === "down" ? "text-down" : "text-muted"}>{w.text}</span>
      {move.streak > 1 && <span className="text-muted"> · {move.streak} in a row</span>}
    </span>
  );
}

export const SENTIMENT_LABEL = "Sentiment: options and headlines as two factors, not all of it. Options top fifth: the calls side passed a 20-session history test before costs only; it failed after costs and does not survive the site-wide check for chance passes; headlines and their agreement are untested, shown as context, not used in any score";

/** The sentiment cell: options lean and headline tone side by side, "–" until loaded or when not read. */
export function SentimentCellFor({ symbol, kit }: { symbol: string; kit: ContextKit }) {
  return <SentimentCell row={kit.sentiment?.rows[symbol.toUpperCase()]} />;
}

/** The options-lean cell: the shared badge when loaded, else the page's own read of the same stored day. */
export function LeanCell({ symbol, kit }: { symbol: string; kit: ContextKit }) {
  if (kit.leans) return <OptionsLeanBadge lean={kit.leans[symbol]} evidence={kit.evidence} />;
  const l = kit.view?.rows[symbol]?.lean ?? null;
  if (!l) return <span className="text-xs text-muted">–</span>;
  return (
    <span className="text-xs text-muted" title={`${OPTIONS_LEAN_LABEL}. ${l.calls.toLocaleString("en-US")} calls, ${l.puts.toLocaleString("en-US")} puts on ${l.day}.`}>
      {LEAN_WORDS[l.lean]}
      {l.callShare != null && l.lean !== "thin" ? ` (${share(l.callShare)} calls)` : ""}
    </span>
  );
}

/** A small mark for a stock that also had unusual option volume on its flag day; it opens the Options tab at the stock's row. */
export function UnusualOptionsMark({ flag }: { flag: RunningFlag | undefined }) {
  const o = flag?.options;
  if (!o) return null;
  return (
    <button
      type="button"
      onClick={() => openOptionsRow(flag!.symbol)}
      className="ml-1 inline-block align-middle"
      title={`Unusual option volume on ${flag!.day}: ${o.contracts.toLocaleString("en-US")} contracts${o.multiple != null ? `, ${o.multiple.toFixed(1)}× its own usual` : ""}${o.callShare != null ? `, ${share(o.callShare)} calls` : ""} (the Options tab's rule). Not used by this list's rule. Opens the Options tab at this stock's row.`}
    >
      <Pill tone="muted">options busy ›</Pill>
    </button>
  );
}

/** The short figures for one stock, as a row of labelled values (cards and the table's under-line). */
export function ContextFigures({ c }: { c: ContextRow | undefined }) {
  if (!c) return null;
  const items: Array<[string, string, string]> = [
    ["Short-sale share", share(c.shortShare), c.shortDay ? `Short sales as a share of off-exchange volume reported to FINRA on ${c.shortDay}. Short SALES, not short interest; about half is common (market makers).` : "Not in FINRA's file, or not read yet."],
    ["Dark-pool share", share(c.ats?.ats ?? null), c.ats ? `${atsSentence(c.ats)} ${ATS_BASIS} ${FINRA_NOTICE}` : "Not in FINRA's weekly ATS file, or not read yet."],
    ["$ traded a day", usd(c.dollarVolume20), "Average close × volume over the last 20 sessions."],
    ["From 52-week high", pct(c.fromHigh), "The newest close against the highest close in a year."],
    ["Market value", usd(c.marketCap), c.marketCapBasis === "shares × close" ? "Shares on file with the SEC × the newest close." : c.marketCapBasis === "list build" ? "From the cheap list's build on 2026-12-02." : "Not known."],
    ["Exchange", c.exchange ?? "–", "As the price feed or the SEC names it."],
  ];
  return (
    <dl className="mt-1 flex flex-wrap gap-x-3 gap-y-0.5 text-[11px]">
      {items.map(([k, v, t]) => (
        <div key={k} title={t}>
          <dt className="inline text-muted">{k} </dt>
          <dd className="inline font-mono">{v}</dd>
        </div>
      ))}
    </dl>
  );
}

/** The filed facts for one stock as short lines: listing notices, going-concern words, splits, offerings, cash, insiders. */
export function ContextLines({ c, today }: { c: ContextRow | undefined; today: string }) {
  if (!c) return null;
  const lines = contextLines(c, today);
  if (!lines.length) return null;
  return (
    <ul className="mt-1 space-y-0.5 whitespace-normal font-sans text-[11px] text-muted" title="Facts as filed or read; untested, and used by no rule or record here.">
      {lines.map((l) => (
        <li key={l}>{l}</li>
      ))}
    </ul>
  );
}

/** A bar from −30% to +30%: where the flag is now, with its best and worst stored closes. */
function RunBar({ f }: { f: RunningFlag }) {
  const at = (x: number) => `${Math.max(0, Math.min(100, ((x + RUN_MOVE) / (2 * RUN_MOVE)) * 100))}%`;
  if (f.ret == null) return <span className="text-xs text-muted">–</span>;
  return (
    <span className="relative block h-2 w-full min-w-[6rem] rounded-full bg-border" aria-hidden="true">
      <span className="absolute inset-y-0 left-1/2 w-px bg-muted" />
      {f.worst != null && f.best != null && <span className="absolute inset-y-0 rounded-full bg-muted/40" style={{ left: at(f.worst), right: `calc(100% - ${at(f.best)})` }} />}
      <span className={`absolute -top-0.5 h-3 w-1 rounded ${f.ret >= 0 ? "bg-up" : "bg-down"}`} style={{ left: `calc(${at(f.ret)} - 2px)` }} />
    </span>
  );
}

/** The flags written in the last 20 sessions, each with its run so far toward +30% or −30%. */
export function RunningFlags({ view, live, outcomes }: { view: CheapContextView; live?: Record<string, { price: number }>; /** EXPLODE outcomes so far, by `${symbol}|${flag day}`. */ outcomes?: Record<string, ExplodeSoFar | null> }) {
  const flags = view.running.filter((f) => f.elapsed > 0);
  // tabs15: a phone draws the first 25 cards and "Show all" (176 cards made Under $10 › Prices 61,669 px tall).
  const { shown: phoneFlags, more } = useShowFirst(flags, FIRST_ROWS, "flags");
  if (!view.running.length) return null;
  return (
    <section className="rounded-xl border border-border bg-surface p-4">
      <h3 className="text-base font-semibold">Flags still running</h3>
      <p className="mt-1 text-sm text-muted">
        Each flag is judged on the {RUN_HORIZON} sessions after its flag day: a jump if a close reaches +{Math.round(RUN_MOVE * 100)}%, a fall if one reaches −{Math.round(RUN_MOVE * 100)}%. This is where each one stands so far, from the nightly stored closes. It is not the grade: that is made once, at {RUN_HORIZON} sessions, on Yahoo's split-adjusted closes.
      </p>
      {!flags.length ? (
        <p className="mt-3 text-sm text-muted">Every flag on file is from the newest session; the first run shows after the next close.</p>
      ) : (
        <>
          {/* uiux9 item 5: on a phone the running flags are one line it opens (about 1,300 px of Under $10 › Price flags). */}
          <PhoneFold holds={`the ${flags.length} running ${flags.length === 1 ? "flag" : "flags"}`} className="mt-3 sm:hidden">
          <PhoneList first={5} total={phoneFlags.length} noun="flags here" className="space-y-2" after={more}>
            {phoneFlags.map((f) => (
              <li key={`${f.arm}${f.symbol}${f.day}`} className="rounded-lg border border-border p-2 text-sm">
                <div className="flex items-baseline justify-between gap-2">
                  <span className="font-mono font-medium">{f.symbol}<UnusualOptionsMark flag={f} /></span>
                  <span className={`font-mono ${f.ret == null ? "text-muted" : f.ret >= 0 ? "text-up" : "text-down"}`}>{pct(f.ret, 1)}</span>
                </div>
                <p className="text-xs text-muted">List {f.arm}, flagged {f.day} at ${f.close.toFixed(2)}; {f.left} of {RUN_HORIZON} sessions left</p>
                <div className="mt-1.5"><RunBar f={f} /></div>
                <p className="mt-1 text-[11px] text-muted">Best {pct(f.best, 1)}, worst {pct(f.worst, 1)}{f.missing ? `; ${f.missing} session${f.missing === 1 ? "" : "s"} with no stored close` : ""}{f.broken ? "; a split since the flag day, so no return is given" : ""}</p>
                {outcomes && <div className="mt-1 flex items-center gap-2 text-[11px]"><span className="text-muted">Explode so far</span><ExplodeCell o={outcomes[`${f.symbol}|${f.day}`] ?? null} /></div>}
              </li>
            ))}
          </PhoneList>
          </PhoneFold>
          {/* tabs39: about 200 running flags (live check): the table scrolls in its own box with its header kept in view. */}
          <div className="mt-3 hidden max-h-[75vh] overflow-auto sm:block" tabIndex={0} aria-label="Flags still running, scrolls">
            <table className={`w-full text-sm ${outcomes ? "min-w-[52rem]" : "min-w-[44rem]"}`}>
              <thead className="sticky top-0 z-20 bg-surface">
                <tr className="text-left text-xs uppercase tracking-wider text-muted">
                  <th className="sticky left-0 z-10 bg-surface py-1 pr-3 font-medium">Stock</th>
                  <th className="py-1 pr-3 font-medium">List</th>
                  <th className="py-1 pr-3 font-medium">Flagged</th>
                  <th className="py-1 pr-3 text-right font-medium">Flag close</th>
                  <th className="py-1 pr-3 text-right font-medium">So far</th>
                  <th className="py-1 pr-3 font-medium">−30% to +30%</th>
                  <th className="py-1 pr-3 text-right font-medium">Best / worst</th>
                  <th className="py-1 pr-3 text-right font-medium">Sessions left</th>
                  {outcomes && <th className="py-1 font-medium" title={EXPLODE_NOTE}>Explode so far</th>}
                </tr>
              </thead>
              <tbody>
                {flags.map((f) => {
                  const now = live?.[f.symbol]?.price;
                  const liveRet = !f.broken && now != null && Number.isFinite(now) && now > 0 ? now / f.close - 1 : null;
                  return (
                    <tr key={`${f.arm}${f.symbol}${f.day}`} className="border-t border-border align-top">
                      <td className="sticky left-0 z-10 bg-surface py-1.5 pr-3 font-mono" title={f.name}>{f.symbol}<UnusualOptionsMark flag={f} /></td>
                      <td className="py-1.5 pr-3">{f.arm}</td>
                      <td className="whitespace-nowrap py-1.5 pr-3 font-mono text-xs">{f.day}</td>
                      <td className="py-1.5 pr-3 text-right font-mono">${f.close.toFixed(2)}</td>
                      <td className={`py-1.5 pr-3 text-right font-mono ${f.ret == null ? "text-muted" : f.ret >= 0 ? "text-up" : "text-down"}`} title={f.lastDay ? `Stored close on ${f.lastDay}${liveRet != null ? `; ${pct(liveRet, 1)} at the latest quote` : ""}` : f.broken ? "A split since the flag day: stored closes either side do not compare." : "No stored close since the flag day."}>
                        {pct(f.ret, 1)}
                        {liveRet != null && <span className="block text-[10px] text-muted">{pct(liveRet, 1)} live</span>}
                      </td>
                      <td className="py-1.5 pr-3 align-middle"><RunBar f={f} /></td>
                      <td className="whitespace-nowrap py-1.5 pr-3 text-right font-mono text-xs">{pct(f.best, 1)} / {pct(f.worst, 1)}</td>
                      <td className="py-1.5 pr-3 text-right font-mono">{f.left}{f.missing ? <span className="block text-[10px] text-muted">{f.missing} unread</span> : null}</td>
                      {outcomes && <td className="py-1.5"><ExplodeCell o={outcomes[`${f.symbol}|${f.day}`] ?? null} /></td>}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <p className="mt-2 text-xs text-muted">
            Stored closes are kept only while a stock is in the $1 to $10 group, so a stock that leaves it (above $10 or under $1) shows sessions with no stored close; its grade still counts them. "options busy" marks a flag whose stock also had unusual option volume on the flag day by the Options tab's rule; it is not part of any list's rule, and tapping it opens the Options tab at the stock's row (when the stock is on that tab's newest day).
            {outcomes ? ` ${EXPLODE_NOTE}` : ""}
          </p>
        </>
      )}
    </section>
  );
}

/** "Lists from …" badge: today's, or how many sessions old. */
export function AgeBadge({ behind }: { behind: number }) {
  return behind > 0 ? <Pill tone="down" dot>{`${behind} session${behind === 1 ? "" : "s"} old`}</Pill> : <Pill tone="up" dot>Latest close</Pill>;
}

/** The notes on where the context comes from, folded. */
export function ContextSources({ view }: { view: CheapContextView }) {
  return (
    <Fold summary="Where the extra columns come from" hint="untested, and used by no rule or record" className="mt-1" inset lazy>
      <ul className="list-disc space-y-1 pl-4 text-xs text-muted">
        <li>Dark-pool share: FINRA's weekly OTC Transparency file (newest published week; Tier 1 stocks two weeks late, Tier 2 four), the shares traded on ATSs (dark pools) divided by the stock's total volume over the same five sessions. Hover the figure for the week and the publication date. Context only, not tested.</li>
        <li>Short-sale share: FINRA's daily short-sale volume file{view.finraDay ? ` for ${view.finraDay}` : " (not read yet)"}. It counts short SALES on off-exchange venues, much of them market makers filling orders, not shares held short.</li>
        <li>Dollars traded, 52-week high and low, volume trend, splits and the exchange: Yahoo's daily chart for two years, read once a day in the collector.</li>
        <li>Listing notices (8-K item 3.01, which is how a company reports a Nasdaq or NYSE warning such as a bid price under $1), offerings, 8-Ks and Form 4 counts: the company's filing list at the SEC. Share counts and cash: the company's filed figures. Going-concern words: the SEC's full-text search of its own 10-K and 10-Q filings in the last 15 months; the words can also appear where doubt is described as resolved, so read the filing.</li>
        <li>Insider buys: open-market purchases (code P) in the newest Form 4s the site has read, over 91 days.<SecHoldNote /></li>
        <li>{OPTIONS_LEAN_LABEL}. Calls against puts on the newest stored OCC day{view.optionsDay ? ` (${view.optionsDay})` : ""}: leans calls at 70% calls or more, puts at 30% or less.</li>
        <li>Every figure is a fact as read, not a forecast and not advice. A "–" means it has not been read or the source has none.{view.collectedAt ? ` Last read by the collector ${view.collectedAt.slice(0, 16).replace("T", " ")} UTC.` : " The collector has not read any yet."}</li>
      </ul>
    </Fold>
  );
}

export function Hidden({ shown, total, children }: { shown: number; total: number; children?: ReactNode }) {
  if (shown === total) return null;
  return (
    <p className="mt-2 text-xs text-muted">
      {total - shown} of {total} hidden by the filters.{children}
    </p>
  );
}
