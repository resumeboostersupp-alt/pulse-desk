import { useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { loadListedDirectory, loadListingQuotes, type DirectoryView } from "@/lib/listed-directory.functions";
import type { DirectoryRow, ListedKind } from "@/lib/listed-directory";
import type { ListingQuote } from "@/lib/symbol-master";
import { nyTime, priceAge } from "@/lib/feed-freshness";
import { LiveQuote } from "@/components/ui/live-quote";
import { fmtSignedPct, toneOfText } from "@/components/ui/format";
import { Fold } from "@/components/ui/fold";

// Labels are repeated here (not imported from listed-directory.ts) so the page's first load carries none of the
// directory code; the rows themselves arrive from the server a page at a time.
const KINDS: Array<{ id: ListedKind | ""; label: string }> = [
  { id: "", label: "All kinds" },
  { id: "stock", label: "Stocks" },
  { id: "adr", label: "ADRs (foreign companies)" },
  { id: "fund", label: "Funds" },
  { id: "preferred", label: "Preferred shares" },
  { id: "note", label: "Notes" },
  { id: "warrant", label: "Warrants" },
  { id: "unit", label: "Units" },
  { id: "right", label: "Rights" },
];
const KIND_ONE: Record<ListedKind, string> = { stock: "Stock", adr: "ADR", fund: "Fund", preferred: "Preferred", warrant: "Warrant", unit: "Unit", right: "Right", note: "Note" };
const EXCHANGES: Array<{ id: string; label: string }> = [
  { id: "", label: "All exchanges" },
  { id: "Q", label: "Nasdaq" },
  { id: "N", label: "NYSE" },
  { id: "A", label: "NYSE American" },
  { id: "P", label: "NYSE Arca" },
  { id: "Z", label: "Cboe BZX" },
  { id: "F", label: "Texas Stock Exchange" },
  { id: "V", label: "IEX" },
  { id: "M", label: "NYSE Texas" },
];
const PAGE_SIZE = 50;
const DASH = "–";

const signedPct = (x: number) => fmtSignedPct(x, 2);
const num = (x: number | null | undefined) => (typeof x === "number" && Number.isFinite(x) ? x.toLocaleString("en-US") : DASH);
const builtDay = (iso: string | null | undefined) => {
  const t = iso ? Date.parse(iso) : NaN;
  return Number.isFinite(t) ? new Date(t).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" }) : DASH;
};

/** The single-asset page's address for one listing. */
export function listingHref(row: Pick<DirectoryRow, "id" | "symbol" | "name">): string {
  const params = new URLSearchParams({ tab: "markets", s: row.id, k: "equity" });
  if (row.symbol !== row.id) params.set("sym", row.symbol);
  if (row.name && row.name !== row.id) params.set("n", row.name);
  return `?${params.toString()}`;
}

/**
 * Every US-listed stock and fund, searchable and a page at a time, each linking to its own price page.
 * onOpen, when given, opens a listing inside the app instead of following the link.
 */
export function ListedDirectory({ onOpen }: { onOpen?: (row: DirectoryRow) => void } = {}) {
  const fetchPage = useServerFn(loadListedDirectory);
  const [text, setText] = useState("");
  const [q, setQ] = useState("");
  const [kind, setKind] = useState<ListedKind | "">("");
  const [exchange, setExchange] = useState("");
  const [page, setPage] = useState(1);
  const [view, setView] = useState<DirectoryView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const fetchQuotes = useServerFn(loadListingQuotes);
  const [quotes, setQuotes] = useState<Record<string, ListingQuote | null>>({});
  const [quotesAt, setQuotesAt] = useState<number | null>(null);

  // Wait for a pause in typing, then start again from the first page.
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
    setError(null);
    fetchPage({ data: { q, kind, exchange, page, pageSize: PAGE_SIZE } })
      .then((next) => {
        if (!stale) setView(next);
      })
      .catch((err: unknown) => {
        if (!stale) setError(err instanceof Error ? err.message : "The directory did not load.");
      })
      .finally(() => {
        if (!stale) setLoading(false);
      });
    return () => {
      stale = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q, kind, exchange, page]);

  // Prices for the rows on screen only (one batched read of at most 50), again every minute while the page is open.
  const visible = (view?.rows ?? []).map((row) => row.id).join(",");
  useEffect(() => {
    if (!visible) return;
    let stale = false;
    const read = () =>
      fetchQuotes({ data: { symbols: visible.split(",") } })
        .then((got) => {
          if (stale) return;
          setQuotes((old) => ({ ...old, ...got.quotes }));
          setQuotesAt(got.readAt);
        })
        .catch(() => undefined);
    read();
    const timer = window.setInterval(read, 60_000);
    return () => {
      stale = true;
      window.clearInterval(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible]);

  const counts = view?.byKind;
  const wide = view?.wide ?? null;
  return (
    // tabs43: until the first page arrives the section holds a capped card's height (60rem, past the 880 px cap), so the
    // OTC directory under it is not drawn in view and then pushed out of the card when 50 rows land (the section went
    // 214 -> 2,556 px: equity/directory 0.327 wide, live check 51640437766). A failed read lets go of the hold.
    <section className={`mt-4 rounded-xl border border-border bg-surface${!view && !error ? " min-h-[60rem]" : ""}`} data-directory-section>
      <div className="border-b border-border px-4 py-3">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-sm font-medium">Every US-listed stock, ADR and fund</h2>
          <span className="text-xs text-muted">
            {view ? `${num(view.listed)} listings · list read ${builtDay(view.builtAt)}${view.source === "built-in copy" ? " (built-in copy; the daily read is not stored yet)" : ""}` : loading ? "Loading…" : DASH}
          </span>
        </div>
        {/* tabs42: both lines hold their place before the directory arrives (they came in as two to eight lines and pushed
            the search and the table down: equity/directory wide 0.38, dy 88 px, live check 51594364121). tabs43: each is two
            lines of 20 px on a wide screen, so both hold 40 px there (they held 32 and 16: dy 32, live check 51640437766). */}
        {!(view && counts) && <p className="mt-1 min-h-20 text-xs text-muted sm:min-h-10" data-directory-held>{error ? DASH : "Reading the directory…"}</p>}
        {view && counts && (
          <p className="mt-1 min-h-20 text-xs text-muted sm:min-h-10">
            {num(counts.stock)} stocks, {num(counts.adr)} ADRs (foreign companies' shares), {num(counts.fund)} funds, {num(counts.preferred)} preferred shares, {num(counts.note)} notes, {num(counts.warrant)} warrants, {num(counts.unit)} units and {num(counts.right)} rights, from Nasdaq Trader's lists of Nasdaq and other US exchange listings. {num(view.scannedCount)} are in the daily scan.
          </p>
        )}
        {!view && <p className="mt-1 min-h-12 text-xs text-muted sm:min-h-10" aria-hidden="true" />}
        {view && (
          <p className="mt-1 min-h-12 text-xs text-muted sm:min-h-10">
            {wide
              ? `Wider nightly scan, close of ${wide.day}: ${num(wide.asked)} of ${num(wide.total)} other listed stocks and ADRs asked for, ${num(wide.measured)} measured, ${num(wide.atOrAboveOne)} at $1 or more${wide.done ? "" : " (still paging through the list, a slice each collector run)"}.`
              : "Wider nightly scan of the other listed stocks and ADRs: – (no session stored yet)."}
          </p>
        )}
        <Fold summary="How this is worked out" hint="what the tags mean, where prices and kinds come from" className="mt-2" inset>
        <p className="text-xs text-muted">
          Rows tagged "scanned daily" are in the site's daily scan of US stocks worth $1 billion or more; "wider scan" rows are common stocks and ADRs measured by the same flags each night, for browsing only. Every listing has its own page with prices, and filing facts where the company files them; none outside the $1B+ list is in any tested list. Prices are for the rows on screen only: each rides Yahoo's live stream while it is on screen (marked Live when a trade is under a minute old; the stream has room for these 50 rows ahead of the board's) and is otherwise Yahoo's latest from the page's one-minute poll, with the trade time Yahoo gives; "–" where Yahoo gave none. The day's change is the poll's. Kinds come from the exchange's symbol and the security's name; funds without an ETF flag (closed-end funds) are recognised by name and a few may be labelled as stocks.
        </p>
        </Fold>
        <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-[minmax(0,1fr)_auto_auto]">
          <input
            value={text}
            onChange={(event) => setText(event.target.value)}
            placeholder="Symbol or name"
            aria-label="Search every US-listed stock and fund"
            className="min-h-11 w-full rounded-md border border-border bg-bg px-3 py-2 text-sm"
          />
          <select
            value={kind}
            onChange={(event) => {
              setKind(event.target.value as ListedKind | "");
              setPage(1);
            }}
            aria-label="Kind"
            className="min-h-11 rounded-md border border-border bg-bg px-2 text-sm"
          >
            {KINDS.map((k) => (
              <option key={k.id || "all"} value={k.id}>
                {k.label}
              </option>
            ))}
          </select>
          <select
            value={exchange}
            onChange={(event) => {
              setExchange(event.target.value);
              setPage(1);
            }}
            aria-label="Exchange"
            className="min-h-11 rounded-md border border-border bg-bg px-2 text-sm"
          >
            {EXCHANGES.map((x) => (
              <option key={x.id || "all"} value={x.id}>
                {x.label}
              </option>
            ))}
          </select>
        </div>
      </div>
      {error && <p className="px-4 py-4 text-sm text-down">{error}</p>}
      {view && !error && view.total === 0 && <p className="px-4 py-4 text-sm text-muted">No listing matches.</p>}
      {view && view.rows.length > 0 && (
        <ul className={`divide-y divide-border ${loading ? "opacity-60" : ""}`}>
          {view.rows.map((row) => (
            <li key={row.symbol}>
              <a
                href={listingHref(row)}
                onClick={
                  onOpen
                    ? (event) => {
                        event.preventDefault();
                        onOpen(row);
                      }
                    : undefined
                }
                className="flex min-h-11 items-center justify-between gap-3 px-4 py-2 hover:bg-bg"
              >
                <span className="min-w-0 truncate">
                  <span className="font-mono text-sm">{row.symbol}</span>
                  <span className="ml-2 text-sm">{row.name || DASH}</span>
                </span>
                <span className="flex shrink-0 items-center gap-2 text-xs text-muted">
                  {(() => {
                    const q = quotes[row.id];
                    if (q === undefined) return null;
                    if (!q) return <span title="Yahoo gave no price for this symbol">{DASH}</span>;
                    const age = priceAge(q.asOf, "equity", quotesAt ?? Date.now(), row.id);
                    // The price rides the live stream while the row is on screen (Live when a trade is under a minute
                    // old); otherwise it is the poll's, with its own trade time. The day's change is the poll's.
                    return (
                      <span className="inline-flex items-baseline gap-1 font-mono" title={`${age.text} Trade time ${nyTime(q.asOf)} (Yahoo, read by the page's one-minute poll). The day's change is from that read.`}>
                        <LiveQuote id={row.id} kind="equity" fallback={{ price: q.price, asOf: q.asOf }} prefix="$" digits={q.price >= 1 ? 2 : 4} showAge={true} staleAge={false} />
                        <span className={toneOfText(signedPct(q.change))}>{signedPct(q.change)}</span>
                        <span className="ml-1 hidden md:inline">{nyTime(q.asOf)}</span>
                      </span>
                    );
                  })()}
                  {row.scanned && <span className="rounded-full border border-primary px-2 py-0.5 text-primary">scanned daily</span>}
                  {!row.scanned && row.wide && <span className="hidden rounded-full border border-border px-2 py-0.5 sm:inline">wider scan</span>}
                  <span>{KIND_ONE[row.kind] ?? DASH}</span>
                  <span className="hidden sm:inline">{row.exchangeName || DASH}</span>
                </span>
              </a>
            </li>
          ))}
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
