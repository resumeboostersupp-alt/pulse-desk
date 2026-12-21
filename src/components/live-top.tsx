// The Live tab's top: the information that matters most, above the wide monitor (owner 2026-12-06: "upgrade the live
// section tab too and make sure the info that matters most is showing"). In order: the market clock, the pulse strip,
// today's catalysts with countdowns, movers that matter (watchlist and board first), the sector heat strip, prediction
// markets moving most in the last hour, and headlines for watched names. Each block has a freshness stamp, "–" for
// anything missing, and its method in a closed fold. No new host: prices from the same live feeds as the monitor,
// everything else from the site's own store or existing loaders.
import type { ReactNode } from "react";
import { DefaultIsEmpty, View, ViewBar } from "@/components/ui/page-views";
import { useEffect, useMemo, useRef, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { Panel, PanelHeader } from "@/components/ui/panel";
import { Fold } from "@/components/ui/fold";
import { Pill } from "@/components/ui/pill";
import { CatalystCalendar, CatalystChip, useCatalystIndex } from "@/components/catalysts";
import { readWatch } from "@/components/watch-star";
import { fmt, pct } from "@/lib/signals";
import { ageText, type LiveKind } from "@/lib/live-hub";
import { useSpotBackup } from "@/lib/use-spot-backup";
import { useLivePrices, type LivePrice } from "@/lib/use-live-prices";
import { countdown, marketClock, marketShut, PULSE, SECTORS, sparkPath, yieldChangeBp } from "@/lib/live-top";
import { SESSION_WORD } from "@/lib/desk-figures";
import { loadLiveTopFn, type LiveTop } from "@/lib/live-top.functions";
import { loadNewsBoard, type NewsBoard } from "@/lib/news-board.functions";
import { loadHaltsBoard, type HaltsLoad } from "@/lib/halts.functions";
import { catalystsFor, recordOfLite, type Catalyst } from "@/lib/catalysts";
import { easternToUtc } from "@/lib/outside/release-calendar";
import { LiveNowBlocks } from "@/components/live-now";
import { liveNowIds, useLiveNow } from "@/lib/use-live-now";
import type { Px } from "@/lib/live-now";
import { useDaySparks } from "@/lib/use-intraday";
import { fmtSigned } from "@/components/ui/format";

const tone = (x: number | null | undefined) => (x == null ? "text-muted" : x > 0 ? "text-up" : x < 0 ? "text-down" : "text-muted");
const stamp = (ms: number | null | undefined, now: number) => (ms == null ? "–" : `${ageText(Math.max(0, now - ms))} ago`);

/** Prices seen since the page opened, per id, for the sparklines (at most one point every 30 seconds). */
function useTrail(prices: ReadonlyMap<string, LivePrice>, ids: readonly string[]): Map<string, number[]> {
  const trail = useRef(new Map<string, { at: number; v: number[] }>());
  const [, bump] = useState(0);
  useEffect(() => {
    let changed = false;
    const now = Date.now();
    for (const id of ids) {
      const p = prices.get(id)?.price;
      if (p == null) continue;
      const t = trail.current.get(id) ?? { at: 0, v: [] };
      if (now - t.at >= 30_000 || !t.v.length) {
        t.v = [...t.v, p].slice(-120);
        t.at = now;
        trail.current.set(id, t);
        changed = true;
      }
    }
    if (changed) bump((x) => x + 1);
  }, [prices, ids]);
  return new Map([...trail.current].map(([k, t]) => [k, t.v]));
}

function Spark({ values, up }: { values: number[] | undefined; up: boolean }) {
  const d = values ? sparkPath(values) : null;
  if (!d) return <span className="inline-block h-[18px] w-[60px] text-center text-[10px] text-muted">–</span>;
  return (
    <svg width="60" height="18" viewBox="0 0 60 18" aria-hidden="true" className="shrink-0">
      <path d={d} fill="none" strokeWidth="1.5" className={up ? "stroke-up" : "stroke-down"} />
    </svg>
  );
}

function ClockLine({ now }: { now: number }) {
  const c = marketClock(now);
  const word = c.holiday ? "Closed today (holiday)" : SESSION_WORD[c.session];
  return (
    <div className="flex flex-wrap items-center gap-2 px-4 py-2 text-sm sm:px-5">
      <Pill tone={c.session === "regular" ? "up" : c.session === "pre" || c.session === "after" ? "accent" : "muted"} dot>
        {word}
      </Pill>
      <span>
        US stocks {c.next.what} in <strong className="tabular-nums">{countdown(c.next.at - now)}</strong>
        <span className="text-muted"> ({new Date(c.next.at).toLocaleString("en-US", { weekday: "short", hour: "numeric", minute: "2-digit", timeZone: "America/New_York" })} ET)</span>
      </span>
      {c.halfDay && <Pill tone="accent">Half day: closes 1:00 PM ET</Pill>}
    </div>
  );
}

const KIND_OF: Record<string, LiveKind> = Object.fromEntries([...PULSE.map((p) => [p.id, p.kind === "coin" ? "coin" : p.kind === "future" ? "future" : p.id === "DX-Y.NYB" || p.kind === "fx" ? "fx" : "fund"]), ...SECTORS.map((s) => [s.id, "fund"])]);

function Tile({ id, label, p, trail, now, via }: { id: string; label: string; p: LivePrice | undefined; trail: number[] | undefined; now: number; /** Where a backup price came from, shown in place of the live status. */ via?: string }) {
  // A yield's day change is in basis points (5.02% from 5.04% is -2 bp, not -0.4%): accuracy audit 2026-12-07.
  const bp = id === "^TNX" ? yieldChangeBp(p?.price ?? null, p?.change ?? null) : null;
  return (
    <div className="min-w-0 bg-surface px-3 py-2">
      <p className="truncate text-[11px] uppercase tracking-wider text-muted">{label}</p>
      <div className="flex items-end justify-between gap-2">
        <div className="min-w-0">
          <p className="truncate font-mono text-sm tabular-nums">{p ? (p.price < 10 ? p.price.toFixed(2) : fmt(p.price)) : "–"}</p>
          <p className={`text-xs tabular-nums ${tone(p?.change)}`} title={p ? `Change from ${p.changeBasis}` : undefined}>{id === "^TNX" ? (bp == null ? "–" : fmtSigned(bp, 1, " bp")) : pct(p?.change ?? null)}</p>
        </div>
        <Spark values={trail} up={(p?.change ?? 0) >= 0} />
      </div>
      <p className="text-[10px] text-muted">{p ? `${via ?? p.status} · ${stamp(p.asOf, now)}` : "no price yet"}</p>
    </div>
  );
}

/** Today's dated catalysts with a countdown to each timed one. */
function TodayCatalysts({ now, symbols }: { now: number; symbols: readonly string[] }) {
  const load = useCatalystIndex();
  const idx = load?.index;
  const items = useMemo(() => {
    type Row = Catalyst & { at: number | null; who: string | null };
    if (!idx) return [] as Row[];
    const wide = catalystsFor({ from: idx.day, rec: null, macro: idx.releases, days: 0 });
    const mine = new Set(symbols.map((s) => s.toUpperCase()));
    const company: Array<Catalyst & { who: string }> = [];
    for (const [s, l] of Object.entries(idx.recs)) {
      for (const c of catalystsFor({ from: idx.day, rec: recordOfLite(s, l), days: 0, includeMarket: false })) if (c.kind === "earnings") company.push({ ...c, who: s });
    }
    company.sort((a, b) => Number(mine.has(b.who)) - Number(mine.has(a.who)));
    const timed = (c: Catalyst) => {
      const m = c.time?.match(/^(\d{1,2}):(\d{2}) (AM|PM) ET$/);
      return m ? easternToUtc(c.date, (Number(m[1]) % 12) + (m[3] === "PM" ? 12 : 0), Number(m[2])) : c.time === "before the open" ? easternToUtc(c.date, 9, 30) : c.time === "after the close" ? easternToUtc(c.date, 16, 0) : null;
    };
    return [...wide.map((c) => ({ ...c, who: null })), ...company.slice(0, 30)].map((c): Row => ({ ...c, at: timed(c) })).sort((a, b) => (a.at ?? 0) - (b.at ?? 0));
  }, [idx, symbols]);
  return (
    <Panel label="Today's catalysts">
      <PanelHeader eyebrow="Today" title="Today's catalysts">
        {!load ? "Loading…" : load.unavailable ? <span className="text-down">{load.unavailable}</span> : idx?.at ? `Company dates stored ${stamp(Date.parse(idx.at), now)}. Watchlist and board names first.` : "Market-wide dates only; no company dates stored yet."}
      </PanelHeader>
      <ul className="divide-y divide-border">
        {items.length ? (
          items.map((c, i) => (
            <li key={i} className="flex flex-wrap items-baseline gap-x-3 px-4 py-1.5 text-sm sm:px-5">
              <span className="w-20 shrink-0 text-xs tabular-nums text-muted">{c.time ?? "–"}</span>
              <span className="min-w-0 flex-1">
                {c.who ? <strong className="font-mono">{c.who} </strong> : null}
                {c.title}
                {c.kind === "earnings" ? <span className="text-muted"> · {c.confidence}</span> : null}
              </span>
              <span className="text-xs tabular-nums text-muted">{c.at == null ? "–" : c.at > now ? `in ${countdown(c.at - now)}` : "out"}</span>
            </li>
          ))
        ) : (
          <li className={`px-4 py-2 text-sm text-muted sm:px-5 ${load ? "" : "min-h-[26rem]"}`}>{load ? "– Nothing scheduled today." : "Reading today's dates…"}</li>
        )}
      </ul>
      <p className="px-4 py-1 text-xs text-muted sm:px-5">Prior and consensus figures for economic releases are not free to read here and show as –.</p>
    </Panel>
  );
}

export function LiveTopBlocks({ universe = [], children }: { universe?: readonly Px[]; /** The full monitor, drawn by the page; it sits in its own sub-tab (nav2). */ children?: ReactNode }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 1_000);
    return () => window.clearInterval(id);
  }, []);
  const shut = marketShut(marketClock(now));
  const [watch, setWatch] = useState<string[]>([]);
  useEffect(() => {
    const read = () => setWatch(readWatch().map((w) => w.symbol.toUpperCase()));
    read();
    window.addEventListener("pulse-desk-watch", read);
    window.addEventListener("focus", read);
    return () => {
      window.removeEventListener("pulse-desk-watch", read);
      window.removeEventListener("focus", read);
    };
  }, []);
  const fetchTop = useServerFn(loadLiveTopFn);
  const [top, setTop] = useState<{ top: LiveTop | null; unavailable: string | null } | null>(null);
  useEffect(() => {
    let cancel = false;
    const go = () => fetchTop().then((r) => !cancel && setTop(r)).catch(() => !cancel && setTop({ top: null, unavailable: "The site's store could not be read." }));
    void go();
    const id = window.setInterval(go, 5 * 60_000);
    return () => {
      cancel = true;
      window.clearInterval(id);
    };
  }, [fetchTop]);
  const board = top?.top?.board ?? [];
  const movers = useMemo(() => [...new Set([...watch, ...board])].slice(0, 60), [watch, board]);
  const liveNow = useLiveNow();
  const nowIds = useMemo(() => liveNowIds(liveNow?.now ?? null), [liveNow]);
  const stockIds = useMemo(() => [...PULSE.filter((p) => p.kind !== "coin").map((p) => p.id), ...SECTORS.map((s) => s.id), ...movers, ...nowIds], [movers, nowIds]);
  const coinIds = useMemo(() => PULSE.filter((p) => p.kind === "coin").map((p) => p.id), []);
  const kinds = useMemo(() => ({ ...KIND_OF, "^VIX3M": "fund" as LiveKind, ...Object.fromEntries([...movers, ...nowIds.filter((s) => s !== "^VIX3M")].map((s) => [s, "stock" as LiveKind])) }), [movers, nowIds]);
  const live = useLivePrices(stockIds, coinIds, { kinds });
  const trailIds = useMemo(() => PULSE.map((p) => p.id), []);
  const trail = useTrail(live.prices, trailIds);
  // sources3: spot gold from Gold-API while Pyth Pro sends none (it has refused the site's key since 2026-12-14).
  const spots = useSpotBackup(!live.prices.get("XAUUSD=X"));
  const spotPrice = (id: string): LivePrice | undefined => {
    const s = spots[id];
    return s ? { price: s.price, asOf: s.asOf, change: null, changeBasis: "the 5 PM ET close", status: "delayed", source: "poll", kind: "fx", instrumentType: null, name: null } : undefined;
  };
  // The day's 5-minute closes (one batched Yahoo spark read a minute); the page's own 30-second trail where there are none.
  const day = useDaySparks();

  const fetchNews = useServerFn(loadNewsBoard);
  const [news, setNews] = useState<NewsBoard | null | undefined>(undefined);
  useEffect(() => {
    let cancel = false;
    fetchNews().then((n) => !cancel && setNews(n)).catch(() => !cancel && setNews(null));
    return () => {
      cancel = true;
    };
  }, [fetchNews]);
  const fetchHalts = useServerFn(loadHaltsBoard);
  const [halts, setHalts] = useState<HaltsLoad | null>(null);

  const moverRows = movers
    .map((s) => ({ s, p: live.prices.get(s), watched: watch.includes(s) }))
    .sort((a, b) => Number(b.watched) - Number(a.watched) || Math.abs(b.p?.change ?? 0) - Math.abs(a.p?.change ?? 0))
    .slice(0, 12);
  const want = new Set(movers);
  const headlines = (news?.items ?? []).filter((i) => i.symbols.some((s) => want.has(s.toUpperCase()))).slice(0, 8);
  const sectors = SECTORS.map((s) => ({ ...s, p: live.prices.get(s.id) })).sort((a, b) => (b.p?.change ?? -Infinity) - (a.p?.change ?? -Infinity));

  return (
    <div className="space-y-4">
      <Panel tone="accent" label="Market now">
        <PanelHeader eyebrow="Live" title="What matters right now" tone="accent" as="h1" lineage="live-price">
          The clock, the big markets, today's dated events and the names you follow, first. The full monitor of every market is below.
        </PanelHeader>
        <ClockLine now={now} />
        {(() => {
          const tiles = (
            <div className="grid grid-cols-2 gap-px border-t border-border bg-border sm:grid-cols-3 lg:grid-cols-5">
              {PULSE.map((p) => (
                <Tile key={p.id} id={p.id} label={p.label} p={live.prices.get(p.id) ?? spotPrice(p.id)} via={!live.prices.get(p.id) && spotPrice(p.id) ? "Gold-API" : undefined} trail={(day?.sparks[p.id]?.closes.length ?? 0) > 1 ? day?.sparks[p.id]?.closes : trail.get(p.id)} now={now} />
              ))}
            </div>
          );
          // tabs1 stage A: with the market shut the tiles mostly read "closed", so they fold and the page opens on
          // today's dated events and the movers (the "Movers and sectors" sub-tab) instead of "Right now".
          return shut ? (
            <Fold summary="The big markets' last prices" hint="US stocks are shut; coins and some futures still trade" className="border-t border-border">
              {tiles}
            </Fold>
          ) : (
            tiles
          );
        })()}
        <Fold summary="How the pulse strip is read" hint="feeds and sparklines" className="border-t border-border">
          <p className="text-sm text-muted">Prices come from the same free feeds as the monitor below (Yahoo's stream and poll; Coinbase for coins). Day change is from the previous close; for coins, over 24 hours; for spot gold (Pyth), from Pyth's 5 PM ET close (its daily break, New York time), shown – until one is stored, and while Pyth sends no spot price the tile shows Gold-API's spot instead (read every five minutes, no day change); the 10-year yield's change is in basis points. Futures are delayed 10 minutes by the exchange and Cboe's VIX and 10-year index 15 minutes, so their tiles say Delayed. The sparkline is today's chart in 5-minute closes from one batched Yahoo read a minute (for futures and coins, the trading day so far as Yahoo counts it); where Yahoo has none (spot gold), it is the prices seen since you opened this page, one point every 30 seconds.{day?.error ? ` The day read failed: ${day.error}.` : ""} A tile with no price shows –.</p>
        </Fold>
      </Panel>

      <DefaultIsEmpty tab="live" empty={shut} />
      <ViewBar />
      <View k="now tape"><LiveNowBlocks now={now} data={liveNow?.now ?? null} unavailable={liveNow?.unavailable ?? null} prices={live.prices} universe={universe} betMoves={top?.top?.betMoves ?? []} /></View>

      <View k="movers" className="space-y-4">
      <div className="grid gap-4 lg:grid-cols-2">
        <TodayCatalysts now={now} symbols={movers} />
        <Panel label="Movers that matter">
          <PanelHeader eyebrow="Your names first" title="Movers that matter">
            Watchlist ★ first, then today's board names, by size of move. {top?.top ? `Board read ${stamp(Date.parse(top.top.at), now)}.` : top?.unavailable ?? "Loading…"}
          </PanelHeader>
          <ul className="divide-y divide-border">
            {moverRows.length ? (
              moverRows.map((r) => (
                <li key={r.s} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-1.5 text-sm sm:px-5">
                  <span className="w-16 font-mono font-medium">{r.watched ? <span className="text-primary">★</span> : null}{r.s}</span>
                  <span className="w-20 text-right tabular-nums">{r.p ? fmt(r.p.price) : "–"}</span>
                  <span className={`w-16 text-right tabular-nums ${tone(r.p?.change)}`}>{pct(r.p?.change ?? null)}</span>
                  <CatalystChip symbol={r.s} />
                </li>
              ))
            ) : (
              <li className={`px-4 py-2 text-sm text-muted sm:px-5 ${top ? "" : "min-h-[26rem]"}`}>{top ? "– Star a stock, or wait for today's board, to see it here." : "Reading today's board…"}</li>
            )}
          </ul>
          <div className="border-t border-border px-4 py-2 text-sm sm:px-5">
            <p className="text-xs font-semibold uppercase tracking-wider text-muted">Volume spikes {top?.top?.spikes.day ? `· ${top.top.spikes.day}` : ""}</p>
            <p className="font-mono text-xs">
              {top?.top?.spikes.rows.length ? top.top.spikes.rows.map((r) => `${r.symbol} ${pct(r.ret1)} on ${r.volumeRatio.toFixed(1)}x volume`).join(" · ") : "–"}
            </p>
          </div>
          <Fold summary="Today's trading halts" hint="loads when opened" onToggle={(open) => { if (open && !halts) fetchHalts().then(setHalts).catch(() => setHalts({ board: null, unavailable: "The halts could not be loaded." })); }} className="border-t border-border">
            {!halts ? <p className="text-sm text-muted">Loading…</p> : halts.unavailable ? <p className="text-sm text-down">{halts.unavailable}</p> : (
              <ul className="space-y-0.5 text-sm">
                {(halts.board?.halts ?? []).slice(0, 12).map((h, i) => (
                  <li key={i}><span className="font-mono">{h.symbol}</span> <span className="text-muted">{h.words}</span></li>
                ))}
                {!halts.board?.halts.length && <li className="text-muted">– No halts stored for today.</li>}
              </ul>
            )}
          </Fold>
        </Panel>
      </div>

      <Panel label="Sector heat">
        <PanelHeader eyebrow="Sectors" title="Sector heat, today" />
        <div className="grid grid-cols-3 gap-px bg-border sm:grid-cols-6 lg:grid-cols-11">
          {sectors.map((s) => {
            const c = s.p?.change;
            const shade = c == null ? "" : c > 0.01 ? "bg-up/25" : c > 0 ? "bg-up/10" : c < -0.01 ? "bg-down/25" : c < 0 ? "bg-down/10" : "";
            return (
              <div key={s.id} className={`bg-surface px-2 py-2 text-center ${shade}`} title={`${s.id}: ${s.p ? `${pct(c ?? null)}, ${s.p.status}` : "no price yet"}`}>
                <p className="truncate text-[11px] text-muted">{s.label}</p>
                <p className={`text-sm tabular-nums ${tone(c)}`}>{pct(c ?? null)}</p>
              </div>
            );
          })}
        </div>
        <p className="px-4 py-1 text-xs text-muted sm:px-5">The eleven Select Sector SPDR funds' day change, live from the same feed.</p>
      </Panel>
      </View>

      <View k="news" className="space-y-4">
      <div className="grid gap-4 lg:grid-cols-2">
        <Panel label="Prediction markets moving">
          <PanelHeader eyebrow="Last hour" title="Prediction markets moving most">
            {top?.top?.betsAt ? `Newest quote ${stamp(Date.parse(top.top.betsAt), now)}.` : "–"} The strategy record's tracked markets only (about ten per exchange).
          </PanelHeader>
          <ul className="divide-y divide-border">
            {top?.top?.betMoves.length ? (
              top.top.betMoves.map((m) => (
                <li key={`${m.venue}-${m.id}`} className="flex items-baseline gap-3 px-4 py-1.5 text-sm sm:px-5">
                  <span className="min-w-0 flex-1 truncate">{m.url ? <a className="hover:text-primary" href={m.url} target="_blank" rel="noreferrer">{m.event}</a> : m.event}{m.outcome ? <span className="text-muted"> · {m.outcome}</span> : null}</span>
                  <span className="shrink-0 tabular-nums text-muted">{Math.round(m.from * 100)}¢ → {Math.round(m.to * 100)}¢</span>
                  <span className={`w-14 shrink-0 text-right tabular-nums ${tone(m.move)}`}>{m.move > 0 ? "+" : ""}{Math.round(m.move * 100)}¢</span>
                </li>
              ))
            ) : (
              <li className="px-4 py-2 text-sm text-muted sm:px-5">– No tracked market moved in the last hour.</li>
            )}
          </ul>
        </Panel>
        <Panel label="Headlines for your names">
          <PanelHeader eyebrow="News" title="Headlines for watched and board names">
            {news === undefined ? "Loading…" : news ? `Read ${stamp(Date.parse(news.at), now)}. Headlines are for reading only; never scored.` : "The headlines could not be read."}
          </PanelHeader>
          <ul className="divide-y divide-border">
            {headlines.length ? (
              headlines.map((h, i) => (
                <li key={i} className="px-4 py-1.5 text-sm sm:px-5">
                  <a className="hover:text-primary" href={h.url} target="_blank" rel="noreferrer">{h.title}</a>
                  <span className="block text-xs text-muted">{h.symbols.join(", ")} · {h.outlet}{h.date ? ` · ${stamp(Date.parse(h.date), now)}` : ""}</span>
                </li>
              ))
            ) : (
              <li className="px-4 py-2 text-sm text-muted sm:px-5">– No headline names a watched or board stock right now.</li>
            )}
          </ul>
        </Panel>
      </div>

      <CatalystCalendar symbols={movers} />
      </View>
      {children}
    </div>
  );
}

