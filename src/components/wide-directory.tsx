import { useEffect, useState, type ReactNode } from "react";
import { DayNote } from "@/components/day-note";
import { useServerFn } from "@tanstack/react-start";
import { loadListing, loadWideDirectory } from "@/lib/universe-wide.functions";
import { listingPriceText, SOURCE_LABEL, VENUE_LABEL } from "@/lib/universe-wide";
import { loadMarketstackBars } from "@/lib/marketstack.functions";
import { preferIntraday } from "@/lib/ms-prefer";
import { ReadAt } from "@/components/ui/read-at";
import { INTRADAY_KEPT_MS, intradayCadenceMs } from "@/lib/freshness";
import { isMarketOpen } from "@/lib/nyse-calendar";
import type { WidePage, WideRow } from "@/lib/universe-wide.server";
import { fmtSignedPct, toneOfText } from "@/components/ui/format";
import { Fold } from "@/components/ui/fold";

// Every stock (marketstack3 b; owner: "Add all stocks. Non negotiable."): US exchanges, US OTC markets and every
// foreign exchange Marketstack covers, a page at a time from the store. Each row says where its price came from and
// how old it is; a listing no free source prices daily says so.
const VENUES: Array<{ id: string; label: string }> = [
  { id: "", label: "Every venue" },
  { id: "listed", label: "US exchanges" },
  { id: "otc", label: "US OTC markets" },
  { id: "foreign", label: "Outside the US" },
];
const PAGE_SIZE = 50;
const DASH = "–";
const num = (x: number | null | undefined) => (typeof x === "number" && Number.isFinite(x) ? x.toLocaleString("en-US") : DASH);

/** The single-asset page's address for one listing. */
export function wideHref(row: Pick<WideRow, "symbol" | "name">): string {
  const params = new URLSearchParams({ tab: "markets", s: row.symbol, k: "equity" });
  if (row.name) params.set("n", row.name);
  return `/?${params.toString()}`;
}

export function WideDirectory({ onOpen }: { onOpen?: (row: WideRow) => void } = {}) {
  const fetchPage = useServerFn(loadWideDirectory);
  const [text, setText] = useState("");
  const [q, setQ] = useState("");
  const [venue, setVenue] = useState("");
  const [country, setCountry] = useState("");
  const [minPrice, setMinPrice] = useState("");
  const [maxPrice, setMaxPrice] = useState("");
  const [page, setPage] = useState(1);
  const [view, setView] = useState<WidePage | null | undefined>(undefined);
  const [loading, setLoading] = useState(false);
  const fetchBars = useServerFn(loadMarketstackBars);
  // marketstack2 round 2: the page's US-exchange rows prefer Marketstack's newest 1-minute bar to the stored close.
  const [bars, setBars] = useState<Awaited<ReturnType<typeof loadMarketstackBars>> | null>(null);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setQ(text.trim());
      setPage(1);
    }, 250);
    return () => window.clearTimeout(timer);
  }, [text]);

  useEffect(() => {
    let stale = false;
    setLoading(true);
    fetchPage({ data: { q, venue, country, minPrice: minPrice || null, maxPrice: maxPrice || null, page, pageSize: PAGE_SIZE } })
      .then((next) => {
        if (!stale) setView(next);
      })
      .catch(() => {
        if (!stale) setView(null);
      })
      .finally(() => {
        if (!stale) setLoading(false);
      });
    return () => {
      stale = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q, venue, country, minPrice, maxPrice, page]);

  const barKey = (view?.rows ?? []).filter((r) => r.venue === "listed").map((r) => r.symbol).join(",");
  useEffect(() => {
    if (!barKey) return;
    let stale = false;
    const read = () =>
      fetchBars({ data: { symbols: barKey.split(",") } })
        .then((b) => !stale && setBars(b))
        .catch(() => undefined);
    void read();
    // Every viewer's copy is kept ten minutes: reading again sooner would only return the same bars.
    const id = window.setInterval(() => document.visibilityState !== "hidden" && void read(), INTRADAY_KEPT_MS);
    return () => {
      stale = true;
      window.clearInterval(id);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [barKey]);

  const counts = view?.counts ?? {};
  const all = (counts.listed ?? 0) + (counts.otc ?? 0) + (counts.foreign ?? 0);
  return (
    <section className="mt-4 rounded-xl border border-border bg-surface">
      <div className="border-b border-border px-4 py-3">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-sm font-medium">Every stock: US exchanges, OTC markets and foreign exchanges</h2>
          <span className="text-xs text-muted">{view ? `${num(all)} listings: ${num(counts.listed)} on US exchanges, ${num(counts.otc)} on US OTC markets, ${num(counts.foreign)} outside the US` : view === null ? "Not set up yet" : "Loading…"}</span>
        </div>
        <Fold summary="Where the prices come from" hint="sources, ages and what is not priced" className="mt-2" inset>
          <p className="text-xs text-muted">
            Each row shows its newest stored close, where it came from and how many sessions old it is (hover a row for the full line). US-listed common stocks and ADRs take the close from the site&apos;s nightly Yahoo scans; every other listing Yahoo carries (OTC names, foreign listings) is read from Yahoo once each session, oldest first; a listing Yahoo has had no answer for three times running is read by Marketstack in rotation{view?.everySessions ? `, about every ${view.everySessions} sessions` : ""}, and its close is shown only once Marketstack&apos;s closes have passed their comparison with Yahoo. A row on a US exchange shows Marketstack&apos;s newest 1-minute bar instead (IEX, one exchange, with the bar&apos;s own time and the move since the stored close) when that bar is newer than the close and within 40% of it; otherwise the close is shown, marked &quot;close&quot; with its day. Browsing only: nothing scored, ranked or tested reads this list.
          </p>
        </Fold>
        <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-[minmax(0,1fr)_auto_auto_6rem_6rem]">
          <input value={text} onChange={(e) => setText(e.target.value)} placeholder="Symbol or name" aria-label="Search every stock" className="col-span-2 min-h-11 w-full rounded-md border border-border bg-bg px-3 py-2 text-sm sm:col-span-1" />
          <select
            value={venue}
            onChange={(e) => {
              setVenue(e.target.value);
              setPage(1);
            }}
            aria-label="Venue"
            className="min-h-11 rounded-md border border-border bg-bg px-2 text-sm"
          >
            {VENUES.map((v) => (
              <option key={v.id || "all"} value={v.id}>
                {v.label}
              </option>
            ))}
          </select>
          <select
            value={country}
            onChange={(e) => {
              setCountry(e.target.value);
              setPage(1);
            }}
            aria-label="Country"
            className="min-h-11 rounded-md border border-border bg-bg px-2 text-sm"
          >
            <option value="">Every country</option>
            {(view?.countries ?? []).map((c) => (
              <option key={c.country} value={c.country}>
                {c.country} ({num(c.n)})
              </option>
            ))}
          </select>
          <input
            value={minPrice}
            onChange={(e) => {
              setMinPrice(e.target.value.replace(/[^0-9.]/g, ""));
              setPage(1);
            }}
            inputMode="decimal"
            placeholder="Min $"
            aria-label="Lowest price"
            className="min-h-11 rounded-md border border-border bg-bg px-2 text-sm"
          />
          <input
            value={maxPrice}
            onChange={(e) => {
              setMaxPrice(e.target.value.replace(/[^0-9.]/g, ""));
              setPage(1);
            }}
            inputMode="decimal"
            placeholder="Max $"
            aria-label="Highest price"
            className="min-h-11 rounded-md border border-border bg-bg px-2 text-sm"
          />
        </div>
      </div>
      {view === null && <p className="px-4 py-4 text-sm text-muted">The list of every stock is not stored yet: the universe step builds it once Marketstack&apos;s directory has been read.</p>}
      {view && view.total === 0 && <p className="px-4 py-4 text-sm text-muted">No listing matches.</p>}
      {view && view.rows.length > 0 && (
        <ul className={`divide-y divide-border ${loading ? "opacity-60" : ""}`}>
          {view.rows.map((row) => {
            const bar = bars?.shown ? bars.bars[row.symbol] : undefined;
            const pick = bar ? preferIntraday({ intraday: { price: bar.price, at: bar.at, interval: bar.interval }, eod: row.price != null && row.day ? { close: row.price, day: row.day, source: row.source ? SOURCE_LABEL[row.source] : "Stored" } : null, now: Date.now() }) : null;
            const since = pick?.basis === "intraday" && row.price != null && row.price > 0 ? pick.price / row.price - 1 : null;
            return (
            <li key={row.symbol}>
              <a
                href={wideHref(row)}
                onClick={
                  onOpen
                    ? (e) => {
                        e.preventDefault();
                        onOpen(row);
                      }
                    : undefined
                }
                className="flex min-h-11 items-center justify-between gap-3 px-4 py-2 hover:bg-bg"
                title={row.fresh}
              >
                <span className="min-w-0 truncate">
                  <span className="font-mono text-sm">{row.symbol}</span>
                  <span className="ml-2 text-sm">{row.name || DASH}</span>
                </span>
                <span className="flex shrink-0 items-center gap-2 text-xs text-muted">
                  {pick?.basis === "intraday" ? (
                    <span className="inline-flex items-baseline gap-1 font-mono" data-ms-bar={row.symbol} title={`${pick.label}; the stored close is from ${row.day ?? "no session"}`}>
                      {listingPriceText(pick.price, row.venue)}
                      {since != null && <span className={toneOfText(fmtSignedPct(since, 2))}>{fmtSignedPct(since, 2)}</span>}
                      <span className="ml-1 font-sans">{bar?.interval === "15min" ? "15-min bar" : "1-min bar"}</span>
                      <ReadAt at={pick.at} every={intradayCadenceMs(bar?.interval, isMarketOpen(Date.now()))} className="font-sans" />
                    </span>
                  ) : row.price != null ? (
                    <span className="inline-flex items-baseline gap-1 font-mono" title={pick?.note ?? row.fresh}>
                      {listingPriceText(row.price, row.venue)}
                      {row.change != null && <span className={toneOfText(fmtSignedPct(row.change, 2))}>{fmtSignedPct(row.change, 2)}</span>}
                      <DayNote change={row.change} note={row.changeNote} />
                      <span className="ml-1">close {row.day}</span>
                    </span>
                  ) : (
                    <span>{row.noFree ? "no free daily source: Marketstack rotation" : "no price yet"}</span>
                  )}
                  <span className="hidden sm:inline">{row.venue === "listed" ? "US exchange" : row.venue === "otc" ? "US OTC" : (row.country ?? "outside the US")}</span>
                </span>
              </a>
            </li>
            );
          })}
        </ul>
      )}
      {view && view.total > 0 && (
        <div className="flex items-center justify-between gap-2 border-t border-border px-4 py-2 text-xs text-muted">
          <span>
            {num((view.page - 1) * view.pageSize + 1)}–{num(Math.min(view.total, view.page * view.pageSize))} of {num(view.total)}
          </span>
          <span className="flex gap-2">
            <button type="button" disabled={view.page <= 1 || loading} onClick={() => setPage((p) => Math.max(1, p - 1))} className="min-h-11 rounded-md border border-border px-3 disabled:opacity-40">
              Previous
            </button>
            <button type="button" disabled={view.page >= view.pages || loading} onClick={() => setPage((p) => p + 1)} className="min-h-11 rounded-md border border-border px-3 disabled:opacity-40">
              Next
            </button>
          </span>
        </div>
      )}
    </section>
  );
}

/**
 * A listing's market page when no daily chart can be drawn (stocks6; owner: "all of those tickers aren't showing"): its
 * stored close with the day and the source, or the plain line saying why there is none (no free source carries it
 * daily; Marketstack reads it in rotation). `missing` is shown only when the symbol is not in the universe at all.
 */
export function ListingClose({ id, missing }: { id: string; missing?: ReactNode }) {
  const fetchOne = useServerFn(loadListing);
  const [row, setRow] = useState<WideRow | null | undefined>(undefined);
  useEffect(() => {
    let live = true;
    setRow(undefined);
    fetchOne({ data: { id } })
      .then((r) => live && setRow(r))
      .catch(() => live && setRow(null));
    return () => {
      live = false;
    };
  }, [id, fetchOne]);
  if (row === undefined) return <p className="mt-2 text-sm text-muted">Looking for {id} among every listing…</p>;
  if (row === null) return <>{missing ?? null}</>;
  return (
    <div className="mt-2 rounded-md border border-border bg-surface-2 px-3 py-2 text-sm" data-listing-close={row.symbol}>
      <p>
        <span className="font-mono">{row.symbol}</span>
        {row.name ? ` · ${row.name}` : ""} · {row.venue === "foreign" ? `${VENUE_LABEL.foreign}${row.country ? ` (${row.country})` : ""}` : VENUE_LABEL[row.venue]}
      </p>
      {row.price != null ? (
        <p className="mt-1">
          Last stored close <span className="font-mono">{listingPriceText(row.price, row.venue)}</span>
          {row.change != null && <span className={`ml-2 font-mono ${toneOfText(fmtSignedPct(row.change, 2))}`}>{fmtSignedPct(row.change, 2)}</span>}
        </p>
      ) : null}
      <p className="mt-1 text-muted">{row.fresh} No daily chart: no source the site reads gives this listing's history.</p>
    </div>
  );
}
