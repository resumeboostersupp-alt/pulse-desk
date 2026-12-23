import { readWithin } from "@/components/client-watch";
import { failedWords } from "@/lib/deadline";
import { useEffect, useMemo, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import type { Quote } from "@/lib/market.functions";
import { fmt } from "@/lib/signals";
import { LiveQuote } from "@/components/ui/live-quote";
import { streamIdOf } from "@/lib/use-stream-price";
import { Fold } from "@/components/ui/fold";
import type { Holding } from "@/lib/holdings";
import { loadLines, type TrendLine } from "@/lib/lines.functions";
import type { PlaysResult } from "@/lib/plays.functions";
import type { PortfolioNow } from "@/lib/portfolio.functions";
import { loadSpikes, type SpikesResult } from "@/lib/volume.functions";
import { fmtSignedPct } from "@/components/ui/format";
import { useFundPrices } from "@/lib/use-fund-prices";
import { fundLevel, roomToLevel } from "@/lib/portfolio-readings";

type Item = { id: string; symbol: string; name: string; kind: Quote["kind"] };
const signed = (x: number, d = 1) => fmtSignedPct(x, d);
const SEEN_KEY = "pulse-desk-seen";

/** What each watched or held market looks like against the scored checks, read from data already on the page. */
function readingOf(item: Item, line: TrendLine | undefined, price: number | null, plays: PlaysResult | null) {
  const room = line?.line && price && price > 0 ? price / line.line - 1 : null;
  const list = plays?.plays?.lists.momentum ?? [];
  const pick = item.kind === "equity" ? list.find((row) => row.symbol === item.id) : undefined;
  const left = item.kind === "equity" && (plays?.plays?.left ?? []).some((row) => row.symbol === item.id);
  const listText = item.kind !== "equity" ? "" : pick ? `On the list, rank ${pick.rank}` : left ? "Dropped off the list" : "";
  // A short code for "what state is this in", so a change since the last visit can be noticed.
  const state = `${room == null ? "?" : room >= 0 ? "up" : "down"}|${pick ? "on" : left ? "left" : "off"}`;
  return { room, listText, onList: !!pick, left, state };
}

/**
 * The top of the Today page: the readings that can change what someone does,
 * before anything else. Funds under the uptrend rule, the markets the visitor
 * holds or watches with their trend and list lights, and the last session's
 * heavy-volume days.
 */
export function TodayReadings({
  portfolio,
  holdings,
  watch,
  board,
  plays,
  onGo,
  onOpen,
}: {
  portfolio: PortfolioNow | null | undefined;
  holdings: Holding[];
  watch: Item[];
  board: Quote[] | null;
  plays: PlaysResult | null;
  onGo: (tab: "works" | "holdings" | "spikes") => void;
  onOpen: (quote: Quote) => void;
}) {
  const fetchLines = useServerFn(loadLines);
  const fetchSpikes = useServerFn(loadSpikes);
  const [lines, setLines] = useState<Record<string, TrendLine>>({});
  const [spikes, setSpikes] = useState<SpikesResult | null>(null);
  // clientwatch: a failed read set spikes back to null, which is also "still reading", so the tile said "Loading…" for good.
  const [spikesFailed, setSpikesFailed] = useState<string | null>(null);
  const [seen, setSeen] = useState<Record<string, string> | null>(null);

  const items = useMemo(() => {
    const out = new Map<string, Item & { held: boolean }>();
    for (const h of holdings) out.set(h.id, { id: h.id, symbol: h.symbol, name: h.name, kind: h.kind as Quote["kind"], held: true });
    for (const w of watch) if (!out.has(w.id)) out.set(w.id, { ...w, held: false });
    return [...out.values()].slice(0, 40);
  }, [holdings, watch]);
  const ids = items.map((item) => item.id).join("|");

  useEffect(() => {
    readWithin(fetchSpikes(), "Heavy-volume days")
      .then((r) => {
        setSpikes(r);
        setSpikesFailed(null);
      })
      .catch((e: unknown) => setSpikesFailed(failedWords(e, "Heavy-volume days could not be read just now.")));
  }, [fetchSpikes]);
  useEffect(() => {
    if (!ids) return;
    readWithin(fetchLines({ data: { ids: ids.split("|") } }), "Trend lines")
      .then((rows) => setLines(Object.fromEntries(rows.map((row) => [row.id, row]))))
      .catch(() => setLines({}));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ids]);
  useEffect(() => {
    try {
      setSeen(JSON.parse(window.localStorage.getItem(SEEN_KEY) ?? "{}") as Record<string, string>);
    } catch {
      setSeen({});
    }
  }, []);

  const priceOf = (id: string) => {
    const row = board?.find((quote) => quote.id === id);
    return row && row.price > 0 ? row.price : null;
  };
  const rows = items.map((item) => ({ item, ...readingOf(item, lines[item.id], priceOf(item.id) ?? lines[item.id]?.monthClose ?? null, plays), price: priceOf(item.id) }));
  const ready = rows.filter((row) => row.room != null);
  // Once the readings are in, remember them, so the next visit can say what changed.
  const stateKey = ready.map((row) => `${row.item.id}:${row.state}`).join(",");
  const changed = seen ? ready.filter((row) => seen[row.item.id] && seen[row.item.id] !== row.state) : [];
  useEffect(() => {
    if (!seen || !stateKey) return;
    const timer = window.setTimeout(() => {
      try {
        window.localStorage.setItem(SEEN_KEY, JSON.stringify(Object.fromEntries(ready.map((row) => [row.item.id, row.state]))));
      } catch { /* a private window cannot store it; changes are simply not flagged next time */ }
    }, 15000);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stateKey, seen]);

  const funds = portfolio?.funds ?? [];
  const fundLive = useFundPrices(portfolio);
  const out = funds.filter((fund) => fund.up === false);
  const near = funds
    .filter((fund) => fund.up !== false && fundLevel(fund))
    // fresh1: at the live price when one is streaming (roomToLevel, the one formula), else the last close.
    .map((fund) => ({ fund, room: roomToLevel(fundLive.get(fund.symbol) ?? fund.price, fundLevel(fund)) ?? 0 }))
    .sort((a, b) => a.room - b.room)[0];
  const spikeRows = spikes?.rows ?? [];
  const describe = (state: string) => {
    const [trend, list] = state.split("|");
    return `${trend === "up" ? "above its trend line" : trend === "down" ? "below its trend line" : "no trend reading"}${list === "on" ? ", on the strongest-tenth list" : list === "left" ? ", dropped off the strongest-tenth list" : ""}`;
  };

  return (
    <section className="min-w-0 overflow-hidden rounded-xl border border-primary/40 bg-surface">
      <div className="border-b border-border px-4 py-3">
        <h2 className="text-base font-semibold">Where things stand</h2>
        <p className="mt-0.5 text-sm text-muted">The funds, what you hold and what you watch, at a glance.</p>
        <Fold summary="How this works" hint="what was tested" className="mt-2" inset>
          <p className="text-muted">Where the funds, what you hold and what you watch stand against the checks this site has scored. Only the fund rule passed on complete data; the trend light on a single stock and the strongest-tenth list are descriptions. None of them predicts the next move.</p>
        </Fold>
      </div>

      {changed.length > 0 && (
        <div className="border-b border-border bg-primary/10 px-4 py-3">
          <p className="text-xs font-semibold uppercase tracking-wider text-primary">Changed since your last visit</p>
          <ul className="mt-1 space-y-1 text-sm">
            {changed.map((row) => (
              <li key={row.item.id}>
                <button type="button" onClick={() => onOpen({ id: row.item.id, symbol: row.item.symbol, name: row.item.name, kind: row.item.kind, price: row.price ?? 0, change: 0 })} className="flex min-h-11 w-full items-center py-1 text-left hover:text-primary">
                  <span><span className="font-mono font-medium">{row.item.symbol}</span> is now {describe(row.state)}. It was {describe(seen?.[row.item.id] ?? "")}.</span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="grid gap-px bg-border md:grid-cols-3">
        <button type="button" onClick={() => onGo("works")} className="min-h-11 bg-surface px-4 py-3 text-left hover:bg-surface-2">
          <p className="text-xs uppercase tracking-wider text-muted">Funds under the uptrend rule</p>
          {portfolio === undefined && <p className="mt-1 text-sm text-muted">Loading…</p>}
          {portfolio === null && <p className="mt-1 text-sm text-down">Fund prices did not load.</p>}
          {portfolio && (
            <>
              <p className="mt-1 font-mono text-lg">
                {funds.length - out.length} of {funds.length} held
              </p>
              <p className="text-xs text-muted">
                {out.length ? `In cash: ${out.map((fund) => fund.symbol).join(", ")}. ` : "None in cash. "}
                {near ? `Closest to its exit line: ${near.fund.symbol}, ${signed(near.room)}.` : ""}
              </p>
            </>
          )}
        </button>
        <button type="button" onClick={() => onGo("holdings")} className="min-h-11 bg-surface px-4 py-3 text-left hover:bg-surface-2">
          <p className="text-xs uppercase tracking-wider text-muted">What you hold</p>
          {holdings.length === 0 ? (
            <>
              <p className="mt-1 text-sm">Nothing added yet.</p>
              <p className="text-xs text-muted">Open any chart and press "I hold this" to track it here.</p>
            </>
          ) : (
            <>
              <p className="mt-1 font-mono text-lg">
                {rows.filter((row) => row.item.held && row.room != null && row.room >= 0).length} of {holdings.length} above trend
              </p>
              <p className="text-xs text-muted">
                {rows.filter((row) => row.item.held && row.room != null && row.room < 0).map((row) => row.item.symbol).join(", ") || "None"} below its line.
                {rows.some((row) => row.item.held && row.left) ? ` Dropped off the list: ${rows.filter((row) => row.item.held && row.left).map((row) => row.item.symbol).join(", ")}.` : ""}
              </p>
            </>
          )}
        </button>
        <button type="button" onClick={() => onGo("spikes")} className="min-h-11 bg-surface px-4 py-3 text-left hover:bg-surface-2">
          <p className="text-xs uppercase tracking-wider text-muted">Heavy-volume days{spikes?.day ? `, ${spikes.day}` : ""}</p>
          {!spikes && <p className="mt-1 text-sm text-muted">{spikesFailed ?? "Loading…"}</p>}
          {spikes && (
            <>
              <p className="mt-1 font-mono text-lg">{spikeRows.length} found</p>
              <p className="text-xs text-muted">{spikeRows.length ? spikeRows.slice(0, 4).map((row) => `${row.symbol} ${signed(row.ret1, 0)}`).join(", ") : spikes.day ? "No stock moved twice its usual amount on three times its volume." : "The list is built after a session is scanned."}</p>
            </>
          )}
        </button>
      </div>

      {rows.length > 0 && (
        <div className="overflow-x-auto border-t border-border">
          <table className="w-full text-left text-sm">
            <thead className="text-xs uppercase tracking-wider text-muted">
              <tr className="border-b border-border">
                <th className="px-4 py-2 font-medium">Held or watched</th>
                <th className="px-2 py-2 font-medium text-right">Price</th>
                <th className="px-2 py-2 font-medium">Trend</th>
                <th className="px-4 py-2 font-medium">Strongest-tenth list</th>
              </tr>
            </thead>
            <tbody className="text-sm">
              {rows.map((row) => (
                <tr key={row.item.id} className="border-t border-border">
                  <td className="px-4 py-0">
                    <button type="button" onClick={() => onOpen({ id: row.item.id, symbol: row.item.symbol, name: row.item.name, kind: row.item.kind, price: row.price ?? 0, change: 0 })} className="flex min-h-11 items-center gap-x-2 py-1 text-left hover:text-primary">
                      <span className="font-mono text-sm font-medium">{row.item.symbol}</span>
                      <span className="text-muted">{row.item.name}</span>
                      {row.item.held && <span className="rounded-full border border-border px-1.5 py-0.5 text-xs text-muted">Held</span>}
                    </button>
                  </td>
                  <td className="px-2 py-2 font-mono text-right">
                    {(() => {
                      // The board's price, followed by the shared stream while the row is on screen.
                      const q = board?.find((quote) => quote.id === row.item.id);
                      if (!q || row.price == null) return row.price != null ? fmt(row.price, row.price < 20 ? 4 : 2) : "—";
                      return <LiveQuote id={streamIdOf(q)} kind={q.kind} fallback={{ price: row.price, asOf: q.asOf ?? null }} digits={row.price < 20 ? 4 : 2} staleAge={false} />;
                    })()}
                  </td>
                  <td className="px-2 py-2">
                    <span className="flex items-center gap-2">
                      <span className={`inline-block h-2 w-2 rounded-full ${row.room == null ? "bg-border" : row.room >= 0 ? "bg-up" : "bg-down"}`} aria-hidden="true" />
                      <span className={row.room == null ? "text-muted" : row.room >= 0 ? "text-up" : "text-down"}>{row.room == null ? "No reading" : `${signed(row.room)} ${row.room >= 0 ? "above" : "below"} its line`}</span>
                    </span>
                  </td>
                  <td className="px-4 py-2">
                    <span className="flex items-center gap-2">
                      <span className={`inline-block h-2 w-2 rounded-full ${row.onList ? "bg-up" : row.left ? "bg-down" : "bg-border"}`} aria-hidden="true" />
                      <span className="text-muted">{row.listText || (row.item.kind === "equity" ? "Not on it" : "Stocks only")}</span>
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {rows.length === 0 && <p className="border-t border-border px-4 py-3 text-xs text-muted">Star a market on its chart to watch it here, with its trend and list lights.</p>}
    </section>
  );
}
