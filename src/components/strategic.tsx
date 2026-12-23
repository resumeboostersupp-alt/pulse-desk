import { PageHeader } from "@/components/ui/page-header";
import { ReadAt } from "@/components/ui/read-at";
import { SignalCellView, useSignalCells } from "@/components/signals-today";
import { marketHref } from "@/lib/market-address";
import { Boxed, View, ViewBar } from "@/components/ui/page-views";
import { Fragment, useEffect, useMemo, useState, type ReactNode } from "react";
import { useServerFn } from "@tanstack/react-start";
import { WideTable } from "@/components/ui/wide-table";
import { Fold } from "@/components/ui/fold";
import { Pill } from "@/components/ui/pill";
import { useFeed } from "@/components/feed-panel";
import { useLivePrices } from "@/lib/use-live-prices";
import { loadStrategicFn, type StrategicView } from "@/lib/strategic.functions";
import { loadAssetNewsFn } from "@/lib/news-pipeline.functions";
import { STRATEGIC, STRATEGIC_CHECKED, STRATEGIC_DROPPED } from "@/lib/strategic-data";
import { IMPORTANCE, IMPORTANCE_CHECKED, MCS_2026_URL, USGS_LIST_URL, DOE_LIST_URL, type MaterialId } from "@/lib/strategic-importance";
import { KIND_ORDER, KIND_WORDS, SORT_WORDS, byMaterial, capNow, passes, pctSigned, sortRows, tableRow, timeline, usdShort, type Filters, type SortKey, type TableRow } from "@/lib/strategic";
import type { SupportKind } from "@/lib/strategic-data";
import { FederalActions } from "@/components/federal-register";

const dash = "–";
const TICKERS = STRATEGIC.map((r) => r.ticker);
const STAGE_WORDS: Record<string, string> = { producing: "Producing", building: "Building", developing: "Permitted, not yet building", permitting: "Permitting", exploring: "Exploring" };
const money = (x: number | null | undefined) => (x == null || !Number.isFinite(x) ? dash : `$${x.toFixed(x < 2 ? 3 : 2)}`);
const clock = (ms: number | null | undefined) => {
  if (ms == null || !Number.isFinite(ms)) return null;
  const at = new Date(ms);
  const t = at.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  return at.toDateString() === new Date().toDateString() ? t : `${at.toLocaleDateString([], { month: "short", day: "numeric" })} ${t}`;
};
const tone = (x: number | null | undefined) => (x == null || !Number.isFinite(x) ? "" : x > 0 ? "text-up" : x < 0 ? "text-down" : "");

function MaterialChips({ ids }: { ids: MaterialId[] }) {
  return (
    <span className="mt-1 flex flex-wrap gap-1">
      {ids.map((m) => (
        <Pill key={m} tone="muted">
          {IMPORTANCE[m].label}
        </Pill>
      ))}
    </span>
  );
}

/** One row's opened view: the government's actions in order, the project, any new award, and the site's own headlines. */
function RowDetail({ r, view }: { r: TableRow; view: StrategicView | null | undefined }) {
  const readNews = useServerFn(loadAssetNewsFn);
  const [news, setNews] = useState<Array<{ title: string; url: string; at: string; sourceName: string }> | null | undefined>(undefined);
  useEffect(() => {
    let alive = true;
    readNews({ data: { symbol: r.row.ticker, kind: "equity" } })
      .then((v) => alive && setNews(v ? v.items.slice(0, 5).map((i) => ({ title: i.title, url: i.url, at: i.at, sourceName: i.sourceName })) : null))
      .catch(() => alive && setNews(null));
    return () => {
      alive = false;
    };
  }, [r.row.ticker]); // eslint-disable-line react-hooks/exhaustive-deps
  const fresh = view?.awards.byTicker[r.row.ticker] ?? [];
  return (
    <div className="space-y-3 text-sm">
      <p>
        <span className="font-medium">{r.row.project}</span> <span className="text-muted">· {r.row.place}</span>
      </p>
      <div>
        <h4 className="text-xs font-medium uppercase tracking-wide text-muted">What the government did</h4>
        <ol className="mt-1 space-y-2">
          {timeline(r.row).map((a, i) => (
            <li key={i} className="border-l-2 border-border pl-3">
              <span className="text-muted">{a.date}</span> · <span className="font-medium">{KIND_WORDS[a.kind]}</span>: {a.what} — {a.agency}.{" "}
              <span className="font-medium">{a.amount != null ? usdShort(a.amount) : "no dollar figure"}</span>
              {a.countInTotal === false && <span className="text-muted"> (not counted again)</span>}
              <span className="text-muted">, {a.status}</span>
              {a.paid != null && <span className="text-muted">; {usdShort(a.paid)} paid out so far (USAspending)</span>}.
              {a.note && <span className="block text-xs text-muted">{a.note}</span>}
              <span className="block text-xs">
                {a.sources.map((s, k) => (
                  <Fragment key={k}>
                    {k > 0 && " · "}
                    <a className="underline decoration-dotted hover:text-fg" href={s.url} target="_blank" rel="noreferrer">
                      {s.name}
                      {a.sources.filter((o) => o.name === s.name).length > 1 ? ` ${a.sources.slice(0, k + 1).filter((o) => o.name === s.name).length}` : ""}
                    </a>
                  </Fragment>
                ))}
              </span>
            </li>
          ))}
        </ol>
      </div>
      {fresh.length > 0 && (
        <div>
          <h4 className="text-xs font-medium uppercase tracking-wide text-muted">New on USAspending since {STRATEGIC_CHECKED} (not yet checked by hand)</h4>
          <ul className="mt-1 space-y-1">
            {fresh.map((n) => (
              <li key={n.id}>
                {n.date ?? dash} · {n.agency} · {usdShort(n.amount)} · {n.description || n.recipient}{" "}
                <a className="text-xs underline decoration-dotted" href={n.link} target="_blank" rel="noreferrer">
                  award record
                </a>
              </li>
            ))}
          </ul>
        </div>
      )}
      <div>
        <h4 className="text-xs font-medium uppercase tracking-wide text-muted">Recent headlines from the site's news store</h4>
        {news === undefined ? (
          <p className="text-muted">Reading…</p>
        ) : news === null ? (
          <p className="text-muted">The news store could not be read just now.</p>
        ) : news.length === 0 ? (
          <p className="text-muted">No stored headline names {r.row.ticker} in the last 30 days.</p>
        ) : (
          <ul className="mt-1 space-y-1">
            {news.map((n) => (
              <li key={n.url}>
                <a className="underline decoration-dotted hover:text-fg" href={n.url} target="_blank" rel="noreferrer">
                  {n.title}
                </a>{" "}
                <span className="text-xs text-muted">
                  {n.sourceName}, {n.at.slice(0, 10)}
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

type Col = { key: string; head: string; has: (r: TableRow) => boolean; cell: (r: TableRow) => ReactNode };

/** Strategic materials: listed miners and processors the US government is backing, with the money, the material's importance and the shares. */
export function StrategicMaterials() {
  const view = useFeed(useServerFn(loadStrategicFn), 30 * 60_000);
  const hub = useLivePrices(TICKERS, []);
  // tabs11: each company's one BUY or NOT A BUY today (its Screener row's reading); government money is not a reading.
  const read = useSignalCells(TICKERS);
  const [sort, setSort] = useState<SortKey>("money");
  const [filters, setFilters] = useState<Filters>({ material: "all", kind: "all" });
  const [open, setOpen] = useState<Record<string, boolean>>({});

  const rows = useMemo(() => {
    return STRATEGIC.map((row) => {
      const live = hub.prices.get(row.ticker);
      const stored = view?.prices?.rows[row.ticker];
      const price = live && live.price > 0 ? live.price : null;
      const cap = view?.caps[row.ticker];
      return tableRow(row, {
        price: price ?? stored?.last?.close ?? null,
        change: live?.change ?? null,
        cap: cap ? capNow(cap.capM * 1e6, cap.last, price ?? stored?.last?.close ?? null) : null,
        base: stored?.base ?? null,
      });
    });
  }, [hub.prices, view]);

  const shown = sortRows(rows.filter((r) => passes(r, filters)), sort);
  const total = rows.reduce((s, r) => s + r.total, 0);
  const materialsUsed = [...new Set(STRATEGIC.flatMap((r) => r.materials))];
  const kindsUsed = KIND_ORDER.filter((k) => STRATEGIC.some((r) => r.actions.some((a) => a.kind === k)));
  const summary = byMaterial();
  const pricesAt = view?.prices?.readAt ?? null;

  const priceOf = (r: TableRow) => {
    const live = hub.prices.get(r.row.ticker);
    if (live && live.price > 0) return { price: live.price, at: live.asOf, word: live.status === "live" ? "Live" : "Last price" };
    const last = view?.prices?.rows[r.row.ticker]?.last;
    return last ? { price: last.close, at: Date.parse(`${last.day}T21:00:00Z`), word: "Last stored close" } : null;
  };

  const cols: Col[] = [
    {
      key: "company",
      head: "Company",
      has: () => true,
      cell: (r) => {
        const fresh = view?.awards.byTicker[r.row.ticker]?.length ?? 0;
        return (
          <div>
            <button type="button" className="min-h-11 text-left" aria-expanded={!!open[r.row.ticker]} onClick={() => setOpen((o) => ({ ...o, [r.row.ticker]: !o[r.row.ticker] }))}>
              <span aria-hidden="true" className="text-muted">{open[r.row.ticker] ? "▾" : "▸"} </span>
              <span className="font-semibold">{r.row.ticker}</span> <span>{r.row.company}</span>{" "}
              <span className="text-xs text-muted">{r.row.exchange === "OTC" ? "OTC (over the counter)" : r.row.exchange}</span>
            </button>
            {/* uiux7 B: the company's own market page, one press from the list (tabs1-review: this tab linked nowhere). */}
            <a href={marketHref(r.row.ticker, "equity")} className="ml-2 inline-flex min-h-11 items-center text-xs text-primary hover:underline sm:min-h-0" aria-label={`Open the ${r.row.ticker} page`}>
              {r.row.ticker} page →
            </a>
            <span className="mt-0.5 block text-xs"><SignalCellView cell={read.cells.get(r.row.ticker)} notRead={read.notRead.get(r.row.ticker)} /></span>
            <MaterialChips ids={r.row.materials} />
            {fresh > 0 && (
              <span className="mt-1 block">
                <Pill tone="accent" dot title={`USAspending shows ${fresh} award${fresh === 1 ? "" : "s"} for this company with activity after ${STRATEGIC_CHECKED}; open the row to see ${fresh === 1 ? "it" : "them"}.`}>
                  New award found since the list was checked
                </Pill>
              </span>
            )}
          </div>
        );
      },
    },
    {
      key: "money",
      head: "Government money",
      has: () => true,
      cell: (r) => (
        <div>
          <span className="font-medium">{r.total > 0 ? usdShort(r.total) : dash}</span>
          {r.biggest && (
            <span className="block text-xs text-muted">
              Biggest: {KIND_WORDS[r.biggest.kind].toLowerCase()}, {r.biggest.agency}, {r.biggest.date.slice(0, 4)}
              {r.biggest.status === "conditional" ? " (conditional)" : ""}
            </span>
          )}
          {r.row.actions.some((a) => a.amount == null) && <span className="block text-xs text-muted">Plus {r.row.actions.filter((a) => a.amount == null).map((a) => KIND_WORDS[a.kind].toLowerCase()).join(", ")} with no dollar figure</span>}
        </div>
      ),
    },
    { key: "stake", head: "Government stake", has: (r) => r.row.stake != null, cell: (r) => (r.row.stake ? <span className="text-xs">{r.row.stake}</span> : <span className="text-xs text-muted">none</span>) },
    {
      key: "importance",
      head: "Import reliance",
      has: () => true,
      cell: (r) => (
        <div className="text-xs">
          {r.row.materials.map((m) => {
            const imp = IMPORTANCE[m];
            return (
              <span key={m} className="block" title={imp.sentence}>
                {imp.label}: <span className="font-medium">{imp.importText}</span>
                {imp.chinaControl ? <span className="text-muted"> · China control</span> : null}
              </span>
            );
          })}
        </div>
      ),
    },
    { key: "stage", head: "Stage", has: (r) => r.row.stage != null, cell: (r) => (r.row.stage ? STAGE_WORDS[r.row.stage] : <span className="text-xs text-muted">no source read says</span>) },
    {
      key: "price",
      head: "Price",
      has: () => true, // tabs29: a figure still being read keeps its column, so none pushes in a second later
      cell: (r) => {
        const p = priceOf(r);
        if (!p) return dash;
        return (
          <span title={`${p.word}${clock(p.at) ? `, ${clock(p.at)}` : ""}. Yahoo through the site's shared price stream.`}>
            {money(p.price)}
            <span className="block whitespace-nowrap text-xs text-muted">{p.word}{clock(p.at) ? `, ${clock(p.at)}` : ""}</span>
          </span>
        );
      },
    },
    { key: "day", head: "Day", has: () => true, cell: (r) => <span className={tone(r.figures.change)}>{pctSigned(r.figures.change)}</span> },
    {
      key: "move",
      head: "Since first action",
      has: () => true,
      cell: (r) => {
        const b = r.figures.base;
        const firstDate = r.first?.date ?? null;
        const stored = view?.prices?.rows[r.row.ticker];
        if (!b || r.move == null) {
          const why = !view?.prices ? "Prices for this column are read once a day by the collector; none stored yet." : stored?.historyFrom && firstDate && firstDate < stored.historyFrom ? `The first action (${firstDate}) is older than the five years of closes read.` : "No close stored for that day.";
          // The reason was only in the hover text; LEU and MP read a bare "–" (dataaudit M17).
          return (
            <span title={why} className="text-muted">
              {dash}
              <span className="block max-w-[14rem] text-xs">{why}</span>
            </span>
          );
        }
        return (
          <span title={`From the ${b.day} close of ${money(b.close)} (first action: ${r.first?.what}, ${firstDate}) to now. Closes: Yahoo, read ${pricesAt?.slice(0, 10) ?? dash}.`}>
            <span className={tone(r.move)}>{pctSigned(r.move, 0)}</span>
            <span className="block whitespace-nowrap text-xs text-muted">from {b.day}</span>
          </span>
        );
      },
    },
    {
      key: "cap",
      head: "Market value",
      has: () => true,
      cell: (r) => {
        if (!view) return <span className="text-xs text-muted">{view === null ? "not read" : "reading…"}</span>;
        const c = view?.caps[r.row.ticker];
        if (r.figures.cap == null || !c) return <span className="text-xs text-muted" title="The site's list build (Nasdaq screener figures) has no share count for this ticker, so no market value or money ÷ value.">no share count stored</span>;
        return (
          <span title={`Market value at the site's list build of ${c.builtAt.slice(0, 10)}${c.last && r.figures.price != null && r.figures.price > 0 ? ", moved by the price since" : ", not moved since (no price now)"} (Nasdaq screener figures; share count taken as unchanged).`}>
            {usdShort(r.figures.cap)}
            <span className="block whitespace-nowrap text-xs text-muted">est. from {c.builtAt.slice(0, 10)}</span>
          </span>
        );
      },
    },
    { key: "share", head: "Money ÷ value", has: () => true, cell: (r) => (!view ? <span className="text-xs text-muted">{view === null ? "not read" : "reading…"}</span> : r.share != null ? `${(r.share * 100).toFixed(r.share < 0.1 ? 1 : 0)}%` : <span className="text-xs text-muted">{r.figures.cap == null ? "no market value" : "no dollar figure"}</span>) },
  ];
  // The four sortable figures come first: the shared wide table shows six columns on a computer (the rest behind
  // "More columns") and four on a phone card.
  const ORDER = ["company", "money", "share", "move", "importance", "price", "day", "cap", "stake", "stage"];
  const visible = cols.filter((c) => shown.some((r) => c.has(r))).sort((a, b) => ORDER.indexOf(a.key) - ORDER.indexOf(b.key));

  return (
    <div className="space-y-4">
      <PageHeader
        title="Strategic materials"
        what={<>US-listed companies that mine or process materials the government calls critical, with the money the government has put in or promised ({usdShort(total)} across {STRATEGIC.length} companies), how much of each material the US imports, and how the shares are doing.</>}
        className="!mb-2"
      >
        <p>Government money is not a buy signal: several backed miners fell after the award. Nothing here is tested.</p>
        <p className="mt-1 text-xs">List checked by hand on {STRATEGIC_CHECKED}; prices live; first-action closes read {pricesAt ? pricesAt.slice(0, 10) : "once the daily step runs"}.</p>
        {/* fresh1: the stored closes' read time against their daily cadence (kv strategic:prices, tab-freshness.ts). */}
        <p className="mt-1"><ReadAt at={pricesAt} every="1 day" prefix="Stored closes " hold /></p>
      </PageHeader>

      <ViewBar />
      <View k="companies" className="space-y-4">
      <section>
        <div className="flex flex-wrap items-end gap-3 text-sm">
          <label className="flex flex-col gap-1">
            <span className="text-xs text-muted">Sort by</span>
            <select className="min-h-11 rounded-lg border border-border bg-bg px-2" value={sort} onChange={(e) => setSort(e.target.value as SortKey)}>
              {(Object.keys(SORT_WORDS) as SortKey[]).map((k) => (
                <option key={k} value={k}>
                  {SORT_WORDS[k]}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-xs text-muted">Material</span>
            <select className="min-h-11 rounded-lg border border-border bg-bg px-2" value={filters.material} onChange={(e) => setFilters((f) => ({ ...f, material: e.target.value as Filters["material"] }))}>
              <option value="all">All materials</option>
              {materialsUsed.map((m) => (
                <option key={m} value={m}>
                  {IMPORTANCE[m].label}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-xs text-muted">Type of support</span>
            <select className="min-h-11 rounded-lg border border-border bg-bg px-2" value={filters.kind} onChange={(e) => setFilters((f) => ({ ...f, kind: e.target.value as Filters["kind"] }))}>
              <option value="all">Any support</option>
              {kindsUsed.map((k) => (
                <option key={k} value={k}>
                  {KIND_WORDS[k as SupportKind]}
                </option>
              ))}
            </select>
          </label>
          <span className="pb-3 text-xs text-muted">
            {shown.length} of {STRATEGIC.length} companies
          </span>
        </div>
        {view === null && <p className="mt-2 text-xs text-muted">The stored closes and award check could not be read just now; the list and live prices still show.</p>}
        {view?.awards.note && <p className="mt-2 text-xs text-muted">{view.awards.note}</p>}
        <Boxed label="Companies the US government is backing" max={64} className="mt-2">
          <WideTable keepSame ariaLabel="Companies the US government is backing" className="sm:overflow-x-auto sm:rounded-xl sm:border sm:border-border sm:bg-surface sm:px-2">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-border text-left text-xs text-muted">
                  {visible.map((c) => (
                    <th key={c.key} className="whitespace-nowrap px-2 py-2 font-medium">
                      {c.head}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {shown.map((r) => (
                  <Fragment key={r.row.ticker}>
                    <tr className="border-b border-border align-top">
                      {visible.map((c) => (
                        <td key={c.key} className="px-2 py-2" data-card={c.key === "company" ? "wide" : undefined}>
                          {c.cell(r)}
                        </td>
                      ))}
                    </tr>
                    {open[r.row.ticker] && (
                      <tr className="border-b border-border bg-surface-2/40">
                        <td colSpan={visible.length} className="px-3 py-3" data-card="wide">
                          <RowDetail r={r} view={view} />
                        </td>
                      </tr>
                    )}
                  </Fragment>
                ))}
              </tbody>
            </table>
          </WideTable>
        </Boxed>
        {!shown.length && <p className="mt-2 text-sm text-muted">No company on the list matches both filters.</p>}
      </section>
      </View>

      <View k="materials" className="space-y-4">
      <section>
        <h3 className="text-base font-semibold">By material</h3>
        <p className="text-xs text-muted">Ranked by how much of the material the US imports (USGS, 2025). A company working two materials counts under both, so the money does not add up to the total above.</p>
        <div className="mt-2">
          <WideTable ariaLabel="Materials ranked by import reliance" className="sm:overflow-x-auto sm:rounded-xl sm:border sm:border-border sm:bg-surface sm:px-2">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-border text-left text-xs text-muted">
                  <th className="px-2 py-2 font-medium">Material</th>
                  <th className="px-2 py-2 font-medium">US imports</th>
                  <th className="px-2 py-2 font-medium">Backed companies</th>
                  <th className="px-2 py-2 font-medium text-right">Their government money</th>
                  <th className="px-2 py-2 font-medium">Top producer</th>
                  <th className="px-2 py-2 font-medium">Export controls</th>
                </tr>
              </thead>
              <tbody>
                {summary.map((m) => {
                  const imp = IMPORTANCE[m.id];
                  return (
                    <tr key={m.id} className="border-b border-border align-top">
                      <td className="px-2 py-2" data-card="wide">
                        <span className="font-medium">{m.label}</span>
                        <span className="block text-xs text-muted">{imp.sentence}</span>
                      </td>
                      <td className="px-2 py-2">
                        {m.importText}
                        {imp.importBasis && <span className="block text-xs text-muted">{imp.importBasis}</span>}
                      </td>
                      <td className="px-2 py-2">
                        {m.companies} <span className="text-xs text-muted">({m.tickers.join(", ")})</span>
                      </td>
                      <td className="px-2 py-2 text-right">{usdShort(m.money)}</td>
                      <td className="px-2 py-2 text-xs">{imp.topProducer ?? <span className="text-muted" title="The USGS summary the table reads gives no production figures for this material">not published by USGS</span>}</td>
                      <td className="px-2 py-2 text-xs">{[imp.chinaControl, imp.otherControl].filter(Boolean).join("; ") || <span className="text-muted" title="No export ban or licence rule for this material in the sources the table reads">none found in the sources read</span>}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </WideTable>
        </div>
        <p className="mt-1 text-xs text-muted">
          Sources:{" "}
          <a className="underline decoration-dotted" href={MCS_2026_URL} target="_blank" rel="noreferrer">
            USGS Mineral Commodity Summaries 2026
          </a>{" "}
          (net import reliance in 2025, world production in 2025, export controls through November 2025) ·{" "}
          <a className="underline decoration-dotted" href={USGS_LIST_URL} target="_blank" rel="noreferrer">
            final 2025 List of Critical Minerals
          </a>{" "}
          (every material here is on it) ·{" "}
          <a className="underline decoration-dotted" href={DOE_LIST_URL} target="_blank" rel="noreferrer">
            DOE critical materials
          </a>
          . Checked {IMPORTANCE_CHECKED}.
        </p>
      </section>
      </View>

      <View k="actions" className="space-y-4">
      <FederalActions />

      <Fold summary="How this list was made" hint={`checked ${STRATEGIC_CHECKED}`}>
        <div className="space-y-2">
          <p>
            <span className="font-medium">What qualifies.</span> A company listed on a US exchange (over-the-counter only when the confirmed federal money is $25 million or more, and marked OTC) whose main business is mining, processing, refining or recycling a material on the 2025 critical minerals list, or making battery or magnet material from it, and that has federal support: an equity stake or warrants, a loan, a grant or award, a stockpile or reserve purchase, a price floor or an offtake.
          </p>
          <p>
            <span className="font-medium">Where the figures come from.</span> Every row and dollar figure was confirmed on {STRATEGIC_CHECKED} from a primary source read that day: USAspending.gov's award records (a loan's face value, a grant's or contract's obligated amount, with what has been paid out where recorded), or the agency's or the company's own release. A conditional loan commitment that a later loan replaced is shown but counted once; draws on a loan are never added to it. Dates are the day the award was signed, or the release's date. Stakes are as the government or the company states them.
          </p>
          <p>
            <span className="font-medium">Prices.</span> The live price and day change come from the site's shared price stream (Yahoo). "Since first action" runs from the close on the day of the earliest government action (or the next trading day) to now; the closes are read once a day, five years back, so older first actions show "–". Market value is the site's list-build figure moved by the price since (share counts taken as unchanged).
          </p>
          <p>
            <span className="font-medium">Kept current.</span> Once a day the collector asks USAspending for contracts, grants and loans to these companies with any action after {STRATEGIC_CHECKED}. An award not already on the row shows as "New award found since the list was checked"; the hand-checked list itself is only changed by a person.
          </p>
          <div>
            <span className="font-medium">Checked and left out.</span>
            <ul className="mt-1 list-disc space-y-1 pl-5">
              {STRATEGIC_DROPPED.map((d) => (
                <li key={d.name}>
                  {d.name}: {d.why}
                </li>
              ))}
            </ul>
          </div>
          <p>
            <span className="font-medium">What is missing.</span> Tax credits, state money, letters of interest that commit nothing, and support recorded under names other than the ones listed. Some company and government sites refused this site's reader (defense.gov among them), so awards announced only there are not counted. No figure here has been tested as a sign of where a share price goes.
          </p>
        </div>
      </Fold>
      </View>
    </div>
  );
}

