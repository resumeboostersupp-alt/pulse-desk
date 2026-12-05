import { useEffect, useRef, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { loadCompanyNews, type CompanyNews } from "@/lib/market.functions";
import { SPIKE_KINDS, SPIKE_MOVE, SPIKE_VOLUME } from "@/lib/volume";
import { loadSpikes, type SpikeItem, type SpikesResult } from "@/lib/volume.functions";
import { volumeResults } from "@/lib/volume-results";
import { StockFactsFor } from "@/components/stock-facts";

const signed = (x: number, d = 1) => `${x >= 0 ? "+" : "−"}${Math.abs(x * 100).toFixed(d)}%`;
const share = (x: number) => `${Math.round(x * 100)}%`;
const capText = (cap: number) => (cap >= 1000 ? `$${(cap / 1000).toFixed(0)}B` : cap ? `$${cap}M` : "");

/** How often a day of this kind still held half its move, pooled over both halves of the scored history. */
function keptRate(id: string, sessions: number): { rate: number; n: number } | null {
  const h = volumeResults.rows.find((row) => row.id === id)?.horizons.find((x) => x.sessions === sessions);
  if (!h) return null;
  const n = h.first.n + h.second.n;
  return n ? { rate: (h.first.kept * h.first.n + h.second.kept * h.second.n) / n, n } : null;
}

function SpikeCard({ item, onOpen, studyFloor }: { item: SpikeItem; onOpen: (pick: { symbol: string; name: string }) => void; studyFloor: number | null }) {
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
          <button type="button" onClick={() => onOpen(item)} className="min-w-0 text-left hover:text-primary">
            <span className="font-mono text-sm font-medium">{item.symbol}</span>
            <span className="ml-2 text-sm">{item.name}</span>
            <span className="mt-0.5 block text-[11px] text-muted">{item.sector}{item.cap ? ` · ${capText(item.cap)}` : ""}</span>
          </button>
          <span className="shrink-0 text-right">
            <span className={`block font-mono text-xl ${up ? "text-up" : "text-down"}`}>{signed(item.ret1)}</span>
            <span className="block font-mono text-[11px] text-muted">{Number.isFinite(item.volumeRatio) ? `${item.volumeRatio.toFixed(1)}×` : "–"} usual volume</span>
            <span className="block font-mono text-[11px] text-muted">closed at {Number.isFinite(item.close) ? `$${item.close.toFixed(item.close < 2 ? 3 : 2)}` : "–"}</span>
          </span>
        </div>
        <p className="mt-2 text-xs text-muted">
          {Number.isFinite(item.z) ? `${Math.abs(item.z).toFixed(1)} times its usual daily move, and it ${where}.` : `It ${where}.`}
          {week && month
            ? large
              ? ` Among large stocks, of ${week.n.toLocaleString()} ${up ? "jumps" : "drops"} like this, ${share(week.rate)} still held at least half the move a week later and ${share(month.rate)} a month later.`
              : ` The history rates were measured on large stocks only (${volumeResults.names} of the 400 largest on the list); this one is smaller, so they are not shown for it.`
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
        <StockFactsFor symbol={item.symbol} className="mt-2" />
        <button type="button" onClick={why} aria-expanded={!!news} className="mt-2 text-xs text-primary hover:underline">
          {news ? "Hide the headlines" : "Why? Show the headlines"}
        </button>
        {news === "loading" && <p className="mt-2 text-xs text-muted">Loading headlines…</p>}
        {news === "failed" && <p className="mt-2 text-xs text-down">The headlines did not load.</p>}
        {news && typeof news === "object" && (
          <div className="mt-2">
            {news.headlines.length === 0 && <p className="text-xs text-muted">No headlines found for {item.symbol}. A move this size with no news is common in smaller stocks.</p>}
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

export function SpikesPanel({ onOpen }: { onOpen: (pick: { symbol: string; name: string }) => void }) {
  const fetchSpikes = useServerFn(loadSpikes);
  const [result, setResult] = useState<SpikesResult | null>(null);
  const [more, setMore] = useState(false);
  useEffect(() => {
    let alive = true;
    fetchSpikes()
      .then((got) => alive && setResult(got))
      .catch(() => alive && setResult({ day: null, checked: 0, rows: [], unavailable: "The list did not load." }));
    return () => {
      alive = false;
    };
  }, [fetchSpikes]);
  const rows = result?.rows ?? [];
  const same = volumeResults.heldSameSize;
  const sameHolds = same.some((row) => row.horizons.some((h) => h.holds));
  const carries = volumeResults.rows.filter((row) => ["up", "down"].includes(row.id)).some((row) => row.horizons.some((h) => h.verdict === "carries on"));
  const closeMatters = (() => {
    const pooled = (id: string) => keptRate(id, 5)?.rate ?? 0;
    return Math.abs(pooled("up-strong") - pooled("up-faded")) >= 0.05;
  })();
  return (
    <div className="space-y-4">
      <section className="rounded-xl border border-primary/40 bg-surface">
        <div className="border-b border-border px-4 py-3">
          <h2 className="text-sm font-medium">Heavy-volume days{result?.day ? `, ${result.day} session` : ""}</h2>
          <p className="text-xs text-muted">
            Stocks that moved at least {SPIKE_MOVE} times their usual daily amount on at least {SPIKE_VOLUME} times their usual volume.
            {result?.day ? ` ${rows.length} found among the ${result.checked} biggest movers of the ${result.scanned != null ? `${result.scanned.toLocaleString()} ` : ""}stocks scanned. Heaviest volume first.` : ""}
          </p>
        </div>
        {!result && <p className="px-4 py-6 text-sm text-muted">Loading…</p>}
        {result?.unavailable && <p className="px-4 py-6 text-sm text-down">The list could not be read: {result.unavailable}</p>}
        {result && !result.unavailable && !result.day && <p className="px-4 py-6 text-sm text-muted">Nothing stored yet. The list is built on the collector's next run after a session is scanned.</p>}
        {result?.day && !rows.length && <p className="px-4 py-6 text-sm text-muted">No stock met both tests in that session.</p>}
        <ul className="grid lg:grid-cols-2">
          {rows.slice(0, more ? 200 : 10).map((item) => (
            <SpikeCard key={item.symbol} item={item} onOpen={onOpen} studyFloor={result?.studyFloor ?? null} />
          ))}
        </ul>
        {rows.length > 10 && (
          <button type="button" onClick={() => setMore((open) => !open)} className="w-full px-4 py-2 text-left text-xs text-primary hover:bg-surface-2">
            {more ? "Show the first 10" : `Show all ${rows.length}`}
          </button>
        )}
      </section>

      <section className="rounded-xl border border-border bg-surface">
        <div className="border-b border-border px-4 py-3">
          <h2 className="text-sm font-medium">Will it hold, or is it a fake spike?</h2>
          <p className="text-xs text-muted">
            Scored on {volumeResults.names} large stocks, {volumeResults.from} to {volumeResults.to}, in two halves split at {volumeResults.split}. "Held" means that at least half of the day's move was still there. "After" is the further move from the close, less the same stocks' ordinary move.
          </p>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="text-[11px] uppercase tracking-wider text-muted">
              <tr className="border-b border-border">
                <th className="px-4 py-2 font-medium">Kind of day</th>
                <th className="px-2 py-2 font-medium">Cases</th>
                <th className="px-2 py-2 font-medium">Held, a week on</th>
                <th className="px-2 py-2 font-medium">Held, a month on</th>
                <th className="px-2 py-2 font-medium">After, a week</th>
                <th className="px-2 py-2 font-medium">After, a month</th>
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
                    <td className="px-2 py-2">{(week.first.n + week.second.n).toLocaleString()}</td>
                    <td className="px-2 py-2">{keptText(kind.id, 5)}</td>
                    <td className="px-2 py-2">{keptText(kind.id, 20)}</td>
                    <td className="px-2 py-2">{signed(week.first.mean, 2)}, {signed(week.second.mean, 2)}</td>
                    <td className="px-2 py-2">{signed(month.first.mean, 2)}, {signed(month.second.mean, 2)}</td>
                    <td className={`px-4 py-2 font-sans ${week.verdict === "no pattern" && month.verdict === "no pattern" ? "text-muted" : "text-fg"}`}>{week.verdict === month.verdict ? week.verdict : `${week.verdict} (week), ${month.verdict} (month)`}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <ul className="space-y-1.5 border-t border-border px-4 py-3 text-xs text-muted">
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
      </section>
    </div>
  );
}
