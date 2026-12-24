// The news pipeline on screen (media round 2, 2026-12-07): the News tab's unified stream (press releases and filings
// apart from commentary), its filters, the sources table, and one asset's news on its panel. Reading only: nothing here
// is scored, and the event chips are fixed word rules whose forward test has judged nothing yet.
import { TabLead } from "@/components/ui/tab-lead";
import { newsLead } from "@/lib/tab-leads";
import { NewsTypeChip } from "@/components/catalyst-id-chips";
import { SiteLink } from "@/components/ui/site-link";
import { marketLink } from "@/lib/go-event";
import { tagOpens } from "@/lib/tabs2-a";
import { Boxed } from "@/components/ui/page-views";
import { useEffect, useMemo, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { loadAssetNewsFn, loadNewsStreamFn, type AssetNewsContext, type NewsStream as Stream, type StreamItem } from "@/lib/news-pipeline.functions";
import { EVENT_WORD, LANE_WORD, STREAM_NOTE, chartFlags, type EventKind, type NewsLane } from "@/lib/news-pipeline";
import type { EventTally } from "@/lib/news-events";
import { ReadAt } from "@/components/ui/read-at";
import { Fold } from "@/components/ui/fold";
import { readWatch } from "@/components/watch-star";
import { parseHoldings } from "@/lib/holdings";
import { mostNamed } from "@/lib/proof-tabs";
import { EmptyState, Skeleton } from "@/components/ui/states";

const PRIMARY: NewsLane[] = ["press", "regulator"];
const SHOWN = 25;

/** "5 min ago", "3 h ago", "2 d ago". */
export function since(iso: string, now = Date.now()): string {
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return "–";
  const m = Math.max(0, Math.round((now - t) / 60_000));
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  return h < 48 ? `${h} h ago` : `${Math.round(h / 24)} d ago`;
}

const chip = (on: boolean) => `min-h-9 rounded-full border px-2.5 py-0.5 text-xs ${on ? "border-primary text-primary" : "border-border text-muted hover:text-fg"}`;

function KindChips({ item }: { item: StreamItem }) {
  return (
    <>
      {item.kinds.map((k) => {
        const loud = k === "offering" && item.dilutive && item.under10.length > 0;
        return (
          <span
            key={k}
            title={loud ? `Offering that adds shares, for an Under $10 stock (${item.under10.join(", ")}). A label from fixed word rules, not a forecast.` : "A label from fixed word rules, not a forecast."}
            className={`rounded border px-1.5 py-0.5 font-mono text-[11px] ${loud ? "border-down bg-down/15 font-semibold text-down" : k === "offering" && item.dilutive ? "border-down/60 text-down" : "border-border text-muted"}`}
          >
            {loud ? "DILUTION · Under $10" : EVENT_WORD[k]}
          </span>
        );
      })}
    </>
  );
}

function Row({ item, now }: { item: StreamItem; now: number }) {
  return (
    <li className="py-2">
      <a href={item.url} target="_blank" rel="noreferrer" className="text-sm hover:underline max-sm:block max-sm:min-h-11 max-sm:py-0.5">
        {item.title}
      </a>
      {item.snippet && <p className="mt-0.5 line-clamp-2 text-xs text-muted">{item.snippet}</p>}
      <div className="mt-1 flex flex-wrap items-center gap-1.5 font-mono text-[11px] text-muted">
        <span>{item.sourceName}</span>
        <span>· {since(item.at, now)}</span>
        {item.alsoOn.length > 0 && <span title={`Also printed by: ${item.alsoOn.join(", ")}`}>· also on {item.alsoOn.length}</span>}
        <KindChips item={item} />
        <NewsTypeChip id={item.id} title={item.title} snippet={item.snippet} lane={item.lane} />
        {/* tabs2 A: a high-confidence ticker (the release names its listing) and a coin open their page; a medium one
            (the company's name only) stays a plain chip, because the match may be wrong. */}
        {item.tags.map((t) =>
          tagOpens(t) ? (
            <SiteLink key={t.symbol} to={marketLink(t.symbol)} title={`High confidence: ${t.how}. Open ${t.symbol}'s page`} className="rounded border border-primary/60 px-1 text-fg no-underline hover:bg-surface-2 max-sm:inline-flex max-sm:min-h-11 max-sm:min-w-11 max-sm:items-center max-sm:justify-center">
              {t.symbol}
            </SiteLink>
          ) : (
            <span key={t.symbol} title={`${t.confidence === "high" ? "High" : "Medium"} confidence: ${t.how}`} className={`rounded px-1 ${t.confidence === "high" ? "border border-primary/60 text-fg" : "border border-dashed border-border"}`}>
              {t.symbol}
              {t.confidence === "medium" ? "?" : ""}
            </span>
          ),
        )}
        {item.coins.map((c) => (
          <SiteLink key={c} to={marketLink(c, null, "crypto")} title={`Open ${c}'s page`} className="rounded border border-border px-1 no-underline hover:bg-surface-2 max-sm:inline-flex max-sm:min-h-11 max-sm:min-w-11 max-sm:items-center max-sm:justify-center">
            {c}
          </SiteLink>
        ))}
      </div>
    </li>
  );
}

function RecordNote({ record }: { record: EventTally | null }) {
  if (!record) return <p className="text-xs text-muted">Forward record 2026-12-07-news-press-events-forward: registered, nothing written yet (it starts with the 2026-12-08 session).</p>;
  const by = (k: string) => record.cells.filter((c) => c.kind === k && c.h === 20)[0];
  return (
    <p className="text-xs text-muted">
      Forward record 2026-12-07-news-press-events-forward (running, nothing judged): {record.written} rows over {record.sessions} sessions; with a 20-session grade: contract {by("contract")?.rows ?? 0}, FDA {by("fda")?.rows ?? 0}, offering {by("offering")?.rows ?? 0} (judged per kind at 100, or on 2027-12-31). Until then the chips are labels only.
    </p>
  );
}

function myList(): Set<string> {
  const out = new Set<string>();
  try {
    for (const w of readWatch()) out.add(w.symbol.toUpperCase().replace(/-USD$/, ""));
    for (const h of parseHoldings(window.localStorage.getItem("pulse-desk-holdings"))) out.add(String(h.symbol ?? "").toUpperCase().replace(/-USD$/, ""));
  } catch {
    /* no storage: an empty list */
  }
  out.delete("");
  return out;
}

/** The News tab's unified stream of the stored feeds. */
export function NewsStream() {
  const fetchStream = useServerFn(loadNewsStreamFn);
  const [data, setData] = useState<(Stream & { record: EventTally | null }) | null | undefined>(undefined);
  const [lane, setLane] = useState<NewsLane | "all">("all");
  const [source, setSource] = useState("all");
  const [kind, setKind] = useState<EventKind | "all">("all");
  const [sector, setSector] = useState("all");
  const [coin, setCoin] = useState("all");
  const [ticker, setTicker] = useState("");
  const [mine, setMine] = useState(false);
  const [mineSet, setMineSet] = useState<Set<string>>(new Set());
  const [more, setMore] = useState<Record<string, boolean>>({});
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    let alive = true;
    const read = () =>
      fetchStream()
        .then((v) => alive && (setData((old) => v ?? old ?? null), setNow(Date.now())))
        .catch(() => alive && setData((old) => old ?? null));
    read();
    const t = setInterval(read, 5 * 60_000);
    return () => {
      alive = false;
      clearInterval(t);
    };
  }, [fetchStream]);
  useEffect(() => {
    if (mine) setMineSet(myList());
  }, [mine]);
  const items = data?.items ?? [];
  const options = useMemo(() => {
    const count = (f: (i: StreamItem) => string[]) => {
      const c = new Map<string, number>();
      for (const i of items) for (const k of f(i)) c.set(k, (c.get(k) ?? 0) + 1);
      return [...c.entries()].sort((a, b) => b[1] - a[1]);
    };
    return { sources: count((i) => [i.sourceName]), kinds: count((i) => i.kinds), sectors: count((i) => i.sectors), coins: count((i) => i.coins) };
  }, [items]);
  const shown = useMemo(() => {
    const want = ticker.trim().toUpperCase();
    return items.filter((i) => {
      if (lane !== "all" && i.lane !== lane) return false;
      if (source !== "all" && i.sourceName !== source) return false;
      if (kind !== "all" && !i.kinds.includes(kind)) return false;
      if (sector !== "all" && !i.sectors.includes(sector)) return false;
      if (coin !== "all" && !i.coins.includes(coin)) return false;
      if (want && !i.tags.some((t) => t.symbol === want) && !i.coins.includes(want) && !i.title.toUpperCase().includes(want)) return false;
      if (mine && !i.tags.some((t) => mineSet.has(t.symbol)) && !i.coins.some((c) => mineSet.has(c))) return false;
      return true;
    });
  }, [items, lane, source, kind, sector, coin, ticker, mine, mineSet]);
  // The most-named companies and coins over the last day (tabs upgrade 2026-12-07): a count of stories, not a signal.
  const named = useMemo(() => mostNamed(items, now, 24, 10), [items, now]);
  const groups: Array<{ id: string; title: string; note: string; items: StreamItem[] }> = [
    { id: "primary", title: "Press releases and filings", note: "Companies' own releases and regulators' notices: primary sources.", items: shown.filter((i) => PRIMARY.includes(i.lane)) },
    { id: "commentary", title: "News and commentary", note: "Markets and crypto outlets writing about companies and coins.", items: shown.filter((i) => !PRIMARY.includes(i.lane)) },
  ];
  const select = "min-h-9 w-full min-w-0 max-w-full rounded-md border border-border bg-bg px-2 text-xs sm:w-auto sm:max-w-[16rem]";
  return (
    <section className="rounded-xl border border-border bg-surface p-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-lg font-semibold">News stream: press releases, regulators, markets and crypto</h2>
        {data !== null && <ReadAt at={data?.at} every="5 min" hold />}
      </div>
      <p className="mt-1 text-sm text-muted">{data?.note ?? STREAM_NOTE}</p>
      {data === undefined && <Skeleton rows={8} label="Reading the stored news" className="mt-2 min-h-[100dvh]" />}
      {data === null && <p className="mt-2 text-sm text-muted">The news store could not be read just now.</p>}
      {data && named.rows.length > 0 && (
        <div className="mt-3 rounded-lg border border-border bg-bg px-3 py-2">
          <TabLead text={newsLead(named.rows, named.items)} />
          <p className="mt-0.5 text-xs text-muted">
            Companies (named by exchange and ticker) and coins, read {since(data.at, now)}. A count of stories, not a signal: the forward test of these labels has judged nothing yet. Tap one to see its stories.
          </p>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {named.rows.map((r) => (
              <button key={r.symbol} type="button" onClick={() => setTicker((cur) => (cur === r.symbol ? "" : r.symbol))} aria-pressed={ticker === r.symbol} className={chip(ticker === r.symbol)}>
                <span className="font-mono">{r.symbol}</span> {r.count}
              </button>
            ))}
          </div>
        </div>
      )}
      {data && (
        <>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <button type="button" className={chip(lane === "all")} onClick={() => setLane("all")}>All ({items.length})</button>
            {(Object.keys(LANE_WORD) as NewsLane[]).map((l) => (
              <button key={l} type="button" className={chip(lane === l)} onClick={() => setLane(l)}>
                {LANE_WORD[l]} ({items.filter((i) => i.lane === l).length})
              </button>
            ))}
            <button type="button" className={chip(mine)} onClick={() => setMine((v) => !v)} aria-pressed={mine} title="Your watchlist and holdings, kept in this browser">
              My holdings and watchlist
            </button>
          </div>
          <div className="mt-2 grid grid-cols-2 items-center gap-2 sm:flex sm:flex-wrap">
            <input value={ticker} onChange={(e) => setTicker(e.target.value)} placeholder="Ticker or coin, e.g. NVDA" aria-label="Ticker or coin" className="col-span-2 min-h-9 w-full rounded-md border border-border bg-bg px-2 py-1 text-sm sm:w-44" />
            <select aria-label="Source" value={source} onChange={(e) => setSource(e.target.value)} className={select}>
              <option value="all">Every source</option>
              {options.sources.map(([n, c]) => <option key={n} value={n}>{n} ({c})</option>)}
            </select>
            <select aria-label="Event kind" value={kind} onChange={(e) => setKind(e.target.value as EventKind | "all")} className={select}>
              <option value="all">Every kind</option>
              {options.kinds.map(([k, c]) => <option key={k} value={k}>{EVENT_WORD[k as EventKind] ?? k} ({c})</option>)}
            </select>
            <select aria-label="Sector" value={sector} onChange={(e) => setSector(e.target.value)} className={select}>
              <option value="all">Every sector</option>
              {options.sectors.map(([k, c]) => <option key={k} value={k}>{k} ({c})</option>)}
            </select>
            <select aria-label="Coin" value={coin} onChange={(e) => setCoin(e.target.value)} className={select}>
              <option value="all">Every coin</option>
              {options.coins.map(([k, c]) => <option key={k} value={k}>{k} ({c})</option>)}
            </select>
          </div>
          {mine && mineSet.size === 0 && <p className="mt-2 text-xs text-muted">Your watchlist and holdings are empty in this browser.</p>}
          {items.length === 0 && <EmptyState className="mt-3" title="Nothing stored yet" reason="The collector reads each feed at its own pace, so the first items appear within half an hour of this update." />}
          <div className="mt-3 grid gap-4 lg:grid-cols-2">
            {groups.map((g) => {
              const list = more[g.id] ? g.items : g.items.slice(0, SHOWN);
              return (
                <div key={g.id}>
                  <h3 className="text-sm font-medium">
                    {g.title} <span className="font-normal text-muted">({g.items.length})</span>
                  </h3>
                  <p className="text-xs text-muted">{g.note}</p>
                  {g.items.length === 0 && items.length > 0 && <p className="mt-2 text-xs text-muted">Nothing matches these filters.</p>}
                  <Boxed label={g.title} max={60} className="mt-1">
                  <ul className="divide-y divide-border">
                    {list.map((i) => <Row key={i.id} item={i} now={now} />)}
                  </ul>
                  </Boxed>
                  {g.items.length > list.length && (
                    <button type="button" className="mt-1 text-xs text-primary hover:underline" onClick={() => setMore((m) => ({ ...m, [g.id]: true }))}>
                      Show all {g.items.length}
                    </button>
                  )}
                </div>
              );
            })}
          </div>
          <p className="mt-3 text-xs text-muted">
            A ticker in a solid box is high confidence (the release names its exchange and ticker, or the feed lists it); one with "?" in a dashed box is medium (the exact company name). A story printed by several sources within a day is shown once, with "also on". {data.total.toLocaleString("en-US")} items stored over the last seven days.
          </p>
          <div className="mt-2">
            <RecordNote record={data.record} />
          </div>
          <Fold summary="News sources" hint={`${data.sources.filter((s) => s.status === "reading").length} of ${data.sources.length} reading`} className="mt-3" inset>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="text-muted">
                  <tr>
                    <th className="py-1 pr-2 font-medium">Source</th>
                    <th className="py-1 pr-2 font-medium text-right">Last read</th>
                    <th className="py-1 pr-2 font-medium text-right">New items a day</th>
                    <th className="py-1 pr-2 font-medium">Status</th>
                    <th className="py-1 pr-2 font-medium">Note and terms</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {data.sources.map((s) => (
                    <tr key={s.id} className={s.status === "paused" || s.status === "failing" ? "text-down" : ""}>
                      <td className="py-1 pr-2 align-top">
                        <span className="font-medium">{s.name}</span>
                        <br />
                        <span className="text-muted">{s.host} · {LANE_WORD[s.lane]}</span>
                      </td>
                      <td className="py-1 pr-2 align-top font-mono text-right">{s.lastRead ? since(s.lastRead, now) : "–"}</td>
                      <td className="py-1 pr-2 align-top font-mono text-right">{s.perDay == null ? "–" : s.perDay.toFixed(s.perDay < 10 ? 1 : 0)}</td>
                      <td className="py-1 pr-2 align-top">{s.status}</td>
                      <td className="py-1 pr-2 align-top text-muted">
                        {s.note}
                        <br />
                        {s.terms}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <h4 className="mt-3 text-xs font-medium">Asked for and not read</h4>
            <ul className="mt-1 space-y-0.5 text-xs text-muted">
              {data.refused.map((r) => (
                <li key={r.name}>
                  <span className="font-medium text-fg">{r.name}</span> ({r.host}, {r.status}): {r.why}
                </li>
              ))}
            </ul>
          </Fold>
        </>
      )}
    </section>
  );
}

/** One asset's stored news on its panel; hands the chart its event flags. */
export function AssetNews({ symbol, kind, onFlags }: { symbol: string; kind: string; onFlags?: (flags: Array<{ t: number; text: string }>) => void }) {
  const fetchNews = useServerFn(loadAssetNewsFn);
  const [ctx, setCtx] = useState<AssetNewsContext | null | undefined>(undefined);
  const [all, setAll] = useState(false);
  const items = ctx === undefined ? undefined : ctx === null ? null : ctx.items;
  useEffect(() => {
    let alive = true;
    setCtx(undefined);
    onFlags?.([]);
    if (kind !== "equity" && kind !== "crypto") return;
    fetchNews({ data: { symbol, kind } })
      .then((v) => {
        if (!alive) return;
        setCtx(v);
        onFlags?.(chartFlags(v?.items ?? []));
      })
      .catch(() => alive && setCtx(null));
    return () => {
      alive = false;
    };
    // onFlags is a state setter from the page; it does not change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fetchNews, symbol, kind]);
  if (kind !== "equity" && kind !== "crypto") return null;
  const now = Date.now();
  const primary = (items ?? []).filter((i) => PRIMARY.includes(i.lane));
  const rest = (items ?? []).filter((i) => !PRIMARY.includes(i.lane));
  const cut = (l: StreamItem[]) => (all ? l : l.slice(0, 5));
  return (
    <Fold inset lazy summary={`News about ${symbol}${items ? ` (${items.length} in 30 days)` : ""}`} hint="press releases, regulators, outlets" className="mt-3">
      {items === undefined && <p className="text-xs text-muted">Reading the stored news…</p>}
      {items === null && <p className="text-xs text-muted">The news store could not be read just now.</p>}
      {items && items.length === 0 && <p className="text-xs text-muted">No stored item in the last 30 days names {symbol} (by its exchange and ticker, a ticker list, or its exact company name).</p>}
      {items && items.length > 0 && (
        <>
          {primary.length > 0 && (
            <>
              <h4 className="text-xs font-medium">Press releases and filings</h4>
              <ul className="divide-y divide-border">{cut(primary).map((i) => <Row key={i.id} item={i} now={now} />)}</ul>
            </>
          )}
          {rest.length > 0 && (
            <>
              <h4 className="mt-2 text-xs font-medium">News and commentary</h4>
              <ul className="divide-y divide-border">{cut(rest).map((i) => <Row key={i.id} item={i} now={now} />)}</ul>
            </>
          )}
          {(primary.length > 5 || rest.length > 5) && !all && (
            <button type="button" className="mt-1 text-xs text-primary hover:underline" onClick={() => setAll(true)}>Show all {items.length}</button>
          )}
          {ctx?.tone && (
            <p className="mt-2 text-xs text-muted">
              Across these sources (untested context, in no score): headline tone v2 {ctx.tone.label === "–" ? `needs 3 distinct headlines in 14 days (${ctx.tone.count})` : `${ctx.tone.label} (mean ${ctx.tone.mean != null ? ctx.tone.mean.toFixed(2) : "–"} over ${ctx.tone.count}; ${ctx.tone.good} good, ${ctx.tone.bad} bad)`}
              {ctx.attention ? ` · attention ${ctx.attention.label === "–" ? `not yet: ${ctx.attention.why ?? "too few days"}` : `${ctx.attention.label} (${ctx.attention.today} stories in 24 h, usual ${ctx.attention.usual != null ? ctx.attention.usual.toFixed(1) : "–"})`}` : ""}. The sentiment card's tested-forward figures read a different feed.
            </p>
          )}
          <p className="mt-2 text-xs text-muted">Event chips (also flagged on the chart) are fixed word rules, not forecasts; their forward test has judged nothing yet.</p>
        </>
      )}
    </Fold>
  );
}
