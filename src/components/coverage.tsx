import { useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { loadListedDirectory, type DirectoryView } from "@/lib/listed-directory.functions";
import type { ScreenerResult } from "@/lib/screener.functions";
import { ADDED_COINS, ADDED_FUTURES, ADDED_FX, ORIGINAL_COIN_IDS, TREASURY_YIELDS, WORLD_INDEXES } from "@/lib/market-lists";
import { fmtSignedPct, toneOfText } from "@/components/ui/format";

// What the site covers (owner 2026-12-06: "add every stock and asset"): counts by kind from the daily read of Nasdaq
// Trader's symbol files, the wider nightly scan's progress, and the board's own lists. Facts about coverage only.

const DASH = "–";
const num = (x: number | null | undefined) => (typeof x === "number" && Number.isFinite(x) ? x.toLocaleString("en-US") : DASH);
const day = (iso: string | null | undefined) => {
  const t = iso ? Date.parse(iso) : NaN;
  return Number.isFinite(t) ? new Date(t).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZone: "America/New_York" }) + " ET" : DASH;
};

/** The board's FX pairs and futures: 7 original majors and 14 original futures, plus the added lists. */
const FX_ON_BOARD = 7 + ADDED_FX.length;
const FUTURES_ON_BOARD = 14 + ADDED_FUTURES.length;

/** Sources tab: every listing by kind, the wider scan, and the coins, currencies and futures on the board. */
export function CoverageCard() {
  const fetchPage = useServerFn(loadListedDirectory);
  const [view, setView] = useState<DirectoryView | null | "failed">(null);
  useEffect(() => {
    let alive = true;
    fetchPage({ data: { page: 1, pageSize: 10 } })
      .then((v) => alive && setView(v))
      .catch(() => alive && setView("failed"));
    return () => {
      alive = false;
    };
  }, [fetchPage]);
  const v = view && view !== "failed" ? view : null;
  const k = v?.byKind;
  const rows: Array<[string, string]> = [
    ["Common stocks", num(k?.stock)],
    ["ADRs (foreign companies' shares)", num(k?.adr)],
    ["Funds (ETFs and closed-end funds)", num(k?.fund)],
    ["Preferred shares", num(k?.preferred)],
    ["Notes (ETNs and listed debt)", num(k?.note)],
    ["Warrants", num(k?.warrant)],
    ["Units", num(k?.unit)],
    ["Rights", num(k?.right)],
  ];
  return (
    <section className="rounded-xl border border-border bg-surface">
      <div className="border-b border-border px-4 py-3">
        <h2 className="text-sm font-medium">What the site covers</h2>
        <p className="mt-1 text-xs text-muted">
          Every US listing from Nasdaq Trader's symbol files (nasdaqlisted.txt and otherlisted.txt on www.nasdaqtrader.com), read once a day by the collector; test issues are left out. Each listing is searchable and has its own page with a chart and Yahoo's latest price.
        </p>
      </div>
      {view === "failed" && <p className="px-4 py-3 text-sm text-down">The listing counts did not load.</p>}
      <div className="grid grid-cols-1 gap-4 px-4 py-3 sm:grid-cols-2">
        <div>
          <p className="text-xs text-muted">
            {v ? `${num(v.listed)} US listings · read ${day(v.builtAt)}${v.source === "built-in copy" ? " (built-in copy; the collector's daily read is not stored yet)" : ""}` : view === "failed" ? DASH : "Loading…"}
          </p>
          <dl className="mt-2 grid grid-cols-[1fr_auto] gap-x-4 gap-y-1 text-sm">
            {rows.map(([label, value]) => (
              <div key={label} className="contents">
                <dt className="text-muted">{label}</dt>
                <dd className="text-right font-mono">{value}</dd>
              </div>
            ))}
          </dl>
        </div>
        <div className="space-y-2 text-sm">
          <p>
            {/* dataaudit M16 (re-read 2026-12-14: Screener 2,463 of 2,488, this line 2,479): each count is a different thing, so each says which. */}
            <span className="text-muted" title="The daily scan's list of $1B+ stocks that are still in today's Nasdaq Trader listings. The Screener's count is smaller: it counts the stocks measured at the last close (one with no close that night is left out).">Daily scan ($1B+ stocks) still listed today: </span>
            <span className="font-mono">{num(v?.scannedCount)}</span>
            <span className="text-muted"> · the Screener counts those measured at the last close</span>
          </p>
          <p>
            <span className="text-muted">Wider nightly scan (other stocks and ADRs): </span>
            <span className="font-mono">{v?.wide ? `${num(v.wide.asked)} of ${num(v.wide.total)} for ${v.wide.day}` : DASH}</span>
          </p>
          <p>
            <span className="text-muted">Coins on the board: </span>
            <span className="font-mono">{num(ORIGINAL_COIN_IDS.length + ADDED_COINS.length)}</span>
            <span className="text-muted"> · every other Coinbase USD coin is searchable and on the Crypto tab's exchange board</span>
          </p>
          <p>
            <span className="text-muted">Currency pairs: </span>
            <span className="font-mono">{num(FX_ON_BOARD)}</span>
            <span className="text-muted"> · futures: </span>
            <span className="font-mono">{num(FUTURES_ON_BOARD)}</span>
            <span className="text-muted"> · world indexes and yields: </span>
            <span className="font-mono">{num(WORLD_INDEXES.length + TREASURY_YIELDS.length)}</span>
          </p>
        </div>
      </div>
    </section>
  );
}

const signed = (x: number) => fmtSignedPct(x, 1);
const FLAG_WORDS: Record<string, string> = { surge: "large up day", plunge: "large down day", high: "3-month high", low: "3-month low" };

/**
 * Screener tab: the wider nightly scan, every listed common stock and ADR outside the $1B+ list, measured with the same
 * four flags. Browsing only: these flags have no record of their own and feed nothing tested.
 */
export function WideScanSection({ wide, onOpen }: { wide: ScreenerResult["wide"]; onOpen: (symbol: string, name: string) => void }) {
  const [shown, setShown] = useState(40);
  if (!wide) {
    return (
      <section className="rounded-xl border border-border bg-surface px-4 py-3">
        <h2 className="text-sm font-medium">Wider scan: every other listed stock and ADR</h2>
        <p className="mt-1 text-sm text-muted">{DASH} No session stored yet. It runs after the main scan has stored the close, a slice of the list each collector run.</p>
      </section>
    );
  }
  const rows = [...wide.flagged].sort((a, b) => Math.abs(b.z ?? 0) - Math.abs(a.z ?? 0));
  return (
    <section className="rounded-xl border border-border bg-surface">
      <div className="border-b border-border px-4 py-3">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-sm font-medium">Wider scan: every other listed stock and ADR</h2>
          <span className="font-mono text-xs text-primary">{rows.length} flagged at $1+</span>
        </div>
        <p className="mt-1 text-xs text-muted">
          Close of {wide.day}: {num(wide.asked)} of {num(wide.total)} listed common stocks and ADRs outside the $1B+ list asked for so far, {num(wide.measured)} measured (the rest had no bar for that session or under 64 sessions of history), {num(wide.atOrAboveOne)} closed at $1 or more.{" "}
          {wide.done ? "The pass is complete." : "Still paging through the list, a slice each collector run."} Last updated {day(wide.updatedAt)}. Same four flags as above, from Yahoo's daily closes; these have no tested record and feed nothing scored.
        </p>
      </div>
      {!rows.length && <p className="px-4 py-4 text-sm text-muted">None flagged yet for {wide.day}.</p>}
      <ul className="max-h-[26rem] divide-y divide-border overflow-auto">
        {rows.slice(0, shown).map((row) => (
          <li key={row.symbol}>
            <button type="button" onClick={() => onOpen(row.symbol, wide.names[row.symbol] ?? row.symbol)} className="grid w-full grid-cols-[1fr_auto] items-baseline gap-3 px-4 py-2 text-left hover:bg-surface-2">
              <span className="min-w-0">
                <span className="font-mono text-sm">{row.symbol}</span>
                <span className="ml-2 truncate text-xs text-muted">{wide.names[row.symbol] ?? DASH}</span>
                <span className="block text-xs text-muted">{row.flags.map((f) => FLAG_WORDS[f] ?? f).join(" · ")}</span>
              </span>
              <span className="text-right font-mono text-xs">
                <span className="text-muted">${row.close.toFixed(2)} </span>
                <span className={toneOfText(signed(row.ret1))}>{signed(row.ret1)}</span>
                {row.z != null && <span className="ml-1 text-muted">{Math.abs(row.z).toFixed(1)}× move</span>}
              </span>
            </button>
          </li>
        ))}
      </ul>
      {rows.length > shown && (
        <button type="button" onClick={() => setShown((n) => n + 80)} className="min-h-11 w-full border-t border-border px-4 text-xs text-muted hover:text-fg">
          Show more ({rows.length - shown} left)
        </button>
      )}
    </section>
  );
}
