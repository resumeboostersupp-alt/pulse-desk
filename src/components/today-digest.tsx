import { readWithin } from "@/components/client-watch";
import { failedWords } from "@/lib/deadline";
import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { addressOpens, startEarly, takeEarly } from "@/lib/early-read";
import { useServerFn } from "@tanstack/react-start";
import { Panel, PanelHeader, PanelLink } from "@/components/ui/panel";
import { Pill } from "@/components/ui/pill";
import { Fold } from "@/components/ui/fold";
import { useAfterHours } from "@/components/after-hours";
import { useSqueezeRead } from "@/components/squeeze-watch";
import { SIZE_LABEL, useBigCatalysts, useCatalystIndex } from "@/components/catalysts";
import { CoinDriverStrip } from "@/components/coin-drivers";
import { loadExplosiveBoardView, type ExplosiveBoardLoad } from "@/lib/explosive-board.functions";
import { loadTodayBetMoves, type TodayMovers } from "@/lib/today-bets.functions";
import { afterHoursResults } from "@/lib/after-hours-results";
import { squeezeHistory } from "@/lib/squeeze-results";
import { cryptoDriversResults } from "@/lib/crypto-drivers-results";
import { cheapStocksResults } from "@/lib/cheap-stocks-results";
import { BOARD } from "@/lib/explosive-board";
import { catalystsFor, chipText, recordOfLite, type Catalyst } from "@/lib/catalysts";
import { readWatch } from "@/components/watch-star";
import { backdropLines, betMovers, DASH, extMovers, newSince, parseSeen, rememberBoard, sessionHeadline, UNTESTED, withinSessions } from "@/lib/daily-tabs";
import { fmtSignedPct } from "@/components/ui/format";

// Today: "since yesterday's close" — one digest of what the other tabs already compute, each block with its source,
// time and tested status, and a link to the tab that has the detail. Nothing here is a call, a pick or advice.

const SEEN_KEY = "pulse-desk-explosive-seen";

// tabs18: an address that opens Since (or Everything) starts the section's two own reads as the script loads, about a
// second before the sub-tab mounts (lib/early-read.ts has the live check's timings).
if (typeof window !== "undefined" && addressOpens(window.location.search, "today", ["since", "all"])) {
  startEarly("today:bets", () => loadTodayBetMoves());
  startEarly("today:board", () => loadExplosiveBoardView());
}
const num = (x: unknown): x is number => typeof x === "number" && Number.isFinite(x);
const signed = (x: number | null | undefined, d = 1) => fmtSignedPct(x, d, DASH);
const pts = (x: number | null | undefined) => (num(x) ? `${x > 0 ? "+" : x < 0 ? "−" : ""}${Math.abs(Math.round(x * 100))} pts` : DASH);
const tone = (x: number | null | undefined) => (!num(x) ? "text-muted" : x > 0 ? "text-up" : x < 0 ? "text-down" : "text-muted");
const at = (ms: number | string | null | undefined) => {
  const t = typeof ms === "string" ? Date.parse(ms) : ms;
  return num(t) ? new Date(t).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZone: "America/New_York" }) + " ET" : DASH;
};

function useNow(every = 60_000): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), every);
    return () => window.clearInterval(id);
  }, [every]);
  return now;
}

function Block({ title, status, tested = false, source, onGo, go, children }: { title: string; status: string; tested?: boolean; source: ReactNode; onGo: (tab: string) => void; go: { tab: string; label: string }; children: ReactNode }) {
  return (
    <Panel>
      <PanelHeader title={title} aside={<Pill tone={tested ? "accent" : "muted"} title={status}>{tested ? "Tested" : "Context"}</Pill>}>
        <span className="text-xs">{source}</span>
      </PanelHeader>
      <div className="px-4 py-3 text-sm sm:px-5">{children}</div>
      <p className="px-4 pb-2 text-[11px] text-muted sm:px-5">{status}</p>
      <PanelLink onClick={() => onGo(go.tab)}>{go.label}</PanelLink>
    </Panel>
  );
}

function Empty({ children }: { children: ReactNode }) {
  return <p className="text-sm text-muted">{DASH} {children}</p>;
}

export function TodayDigest({ onGo, onOpenSymbol }: { onGo: (tab: string) => void; onOpenSymbol?: (symbol: string) => void }) {
  const now = useNow();
  const head = sessionHeadline(now);
  const { load: ah, loading: ahLoading } = useAfterHours();
  // clientwatch: a squeeze read that failed said "Loading…" for good; the read's own state now tells the two apart.
  const { map: squeeze, loading: squeezeLoading } = useSqueezeRead();
  const catalysts = useCatalystIndex();
  const big = useBigCatalysts(3, 6);

  const askBoard = useServerFn(loadExplosiveBoardView);
  const fetchBoard = useCallback(() => takeEarly<ExplosiveBoardLoad>("today:board") ?? askBoard(), [askBoard]);
  const [explosive, setExplosive] = useState<ExplosiveBoardLoad | null>(null);
  useEffect(() => {
    let live = true;
    readWithin(fetchBoard(), "The Explosive board").then((x) => live && setExplosive(x)).catch((e: unknown) => live && setExplosive({ load: null, unavailable: failedWords(e, "The database did not answer.") }));
    return () => {
      live = false;
    };
  }, [fetchBoard]);

  // tabs12: both exchanges' movers in one light read (it was two full market boards, Today's slowest read).
  const askBets = useServerFn(loadTodayBetMoves);
  const fetchBets = useCallback(() => takeEarly<Awaited<ReturnType<typeof loadTodayBetMoves>>>("today:bets") ?? askBets(), [askBets]);
  const [bets, setBets] = useState<{ kalshi: TodayMovers["kalshi"] | string | null; polymarket: TodayMovers["polymarket"] | string | null } | null>(null);
  useEffect(() => {
    let live = true;
    readWithin(fetchBets(), "The market boards")
      .then((r) => ("failed" in r ? { kalshi: r.failed, polymarket: null } : r))
      .catch((e: unknown) => ({ kalshi: failedWords(e, "The market boards could not be read just now."), polymarket: null }))
      .then((b) => live && setBets(b));
    return () => {
      live = false;
    };
  }, [fetchBets]);

  // Explosive board entries new since the last board this browser kept.
  const board = explosive?.load?.board ?? null;
  const lined = useMemo(() => (board?.rows ?? []).filter((r) => r.lined).map((r) => r.s), [board]);
  const [fresh, setFresh] = useState<{ basis: string | null; fresh: string[] } | null>(null);
  useEffect(() => {
    if (!board?.day) return;
    try {
      const seen = parseSeen(window.localStorage.getItem(SEEN_KEY));
      setFresh(newSince(board.day, lined, seen));
      window.localStorage.setItem(SEEN_KEY, JSON.stringify(rememberBoard(seen, board.day, lined)));
    } catch {
      setFresh({ basis: null, fresh: [] });
    }
  }, [board?.day, lined]);

  const view = ah?.view ?? null;
  const backdrop = backdropLines(view?.backdrop, now);
  const movers = extMovers(view?.rows, 6);
  const under10 = useMemo(() => {
    const only = new Set(Object.entries(view?.lists ?? {}).filter(([, l]) => l.includes("under10")).map(([s]) => s));
    return extMovers(view?.rows, 6, only);
  }, [view]);
  const squeezeRows = useMemo(() => [...(squeeze?.values() ?? [])].filter((r) => r.watch).sort((a, b) => (b.score ?? 0) - (a.score ?? 0)).slice(0, 6), [squeeze]);

  const idx = catalysts?.index ?? null;
  const upcoming = useMemo(() => {
    if (!idx) return null;
    const market = withinSessions(catalystsFor({ from: idx.day, rec: null, macro: idx.releases, days: 5 }), idx.day, 2).filter((c) => c.kind !== "claims");
    const watched = new Set(readWatch().filter((w) => w.kind === "equity").map((w) => w.symbol.toUpperCase()));
    let earnings = 0;
    const mine: Catalyst[] = [];
    for (const [s, l] of Object.entries(idx.recs)) {
      for (const c of withinSessions(catalystsFor({ from: idx.day, rec: recordOfLite(s, l), days: 5, includeMarket: false }), idx.day, 2)) {
        if (c.kind !== "earnings") continue;
        earnings += 1;
        if (watched.has(s)) mine.push({ ...c, title: `${s} ${c.title.charAt(0).toLowerCase()}${c.title.slice(1)}` });
      }
    }
    return { market, earnings, mine };
  }, [idx]);

  const betRows = useMemo(() => {
    const lists = [bets?.kalshi, bets?.polymarket].map((b) => (b && typeof b === "object" ? b.movers : null));
    return betMovers(lists, 6);
  }, [bets]);
  const betFailed = [bets?.kalshi, bets?.polymarket].filter((b): b is string => typeof b === "string");
  const betAsOf = [bets?.kalshi, bets?.polymarket].map((b) => (b && typeof b === "object" ? b.asOf : null)).filter(Boolean).sort()[0] ?? null;

  const cheapPassed = cheapStocksResults.arms?.some((a) => a.verdict === "PASS ON HISTORY") ?? false;
  const ahSource = view ? `After-hours collector (Yahoo spark), read ${at(view.at)}; measured from the ${view.p} close` : ahLoading ? "Loading…" : ah?.unavailable ? `Not readable: ${ah.unavailable}` : "No after-hours reading stored yet.";

  return (
    <section className="space-y-4" aria-label="Since yesterday's close">
      <Panel tone="accent">
        <PanelHeader eyebrow={head.state === "open" ? "Market open" : head.state === "pre-market" ? "Pre-market" : head.state === "after hours" ? "After hours" : head.state === "weekend" ? "Weekend" : head.state === "holiday" ? "Market holiday" : "Closed overnight"} title={`Since the ${new Date(`${head.since}T12:00:00Z`).toLocaleDateString("en-US", { timeZone: "UTC", weekday: "long", month: "short", day: "numeric" })} close`} tone="accent" as="h2">
          {/* The server writes this at its own minute and the browser at its own: React must not treat that as a mismatch (#418). */}
          <span suppressHydrationWarning>{head.words} Page time {at(now)}.</span>
        </PanelHeader>
        <Fold summary="How this digest works" hint="sources, times, tested status" className="px-4 py-2 sm:px-5" inset>
          <p className="text-xs text-muted">Each block below is copied from the tab it links to, with that tab's own source and the time it was read. "Tested" marks a block whose figures passed a registered test; "Context" means the figures are descriptions. {UNTESTED} Nothing here reliably predicts the next move, and nothing is a buy, a sell or a size.</p>
        </Fold>
      </Panel>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Block title="Index futures and world markets" status={`Facts with their market's own hours. ${UNTESTED}`} source={ahSource} onGo={onGo} go={{ tab: "futures", label: "Futures" }}>
          {backdrop.length ? (
            <ul className="divide-y divide-border">
              {backdrop.map((b) => (
                <li key={b.id} className="flex items-baseline justify-between gap-2 py-1">
                  <span className="min-w-0">{b.label} <span className="text-xs text-muted">{b.basis}</span></span>
                  <span className="flex items-baseline gap-2">
                    <span className={`font-mono ${tone(b.move)}`}>{signed(b.move, 2)}</span>
                    <span title={b.stateText} className={`text-[11px] ${b.state === "late" ? "text-down" : "text-muted"}`}>{b.state === "live" ? "live" : b.state === "recent" ? "trading" : b.state === "closed" ? "closed" : b.state === "late" ? "stale" : "no time"}</span>
                  </span>
                </li>
              ))}
            </ul>
          ) : <Empty>No futures or world-index reading stored yet{ah?.unavailable ? ` (${ah.unavailable})` : ""}.</Empty>}
          {view?.implied?.SPY?.move != null && <p className="mt-2 text-xs text-muted">S&P 500 fund implied by futures: {signed(view.implied.SPY.move, 2)} against its {view.p} close.</p>}
        </Block>

        <Block title="After-hours and pre-market movers" status={`History ${afterHoursResults.registerId}: ${afterHoursResults.verdict}. The next session's direction is not shown as a forecast.`} source={ahSource} onGo={onGo} go={{ tab: "live", label: "Live (after-hours panel)" }}>
          {movers.length ? (
            <ul className="divide-y divide-border">
              {movers.map((r) => (
                <li key={r.s} className="flex items-baseline justify-between gap-2 py-1">
                  <button type="button" className="font-mono hover:text-primary" onClick={() => onOpenSymbol?.(r.s)}>{r.s}</button>
                  <span className="text-xs text-muted">{r.leg === "pre" ? "pre-market" : "after hours"} · {at(r.lastAt)}{r.reason ? ` · ${r.reason}` : ""}</span>
                  <span className={`font-mono ${tone(r.move)}`}>{signed(r.move)}</span>
                </li>
              ))}
            </ul>
          ) : <Empty>{view ? "No stock on the watched lists has traded outside the session since the close." : "No after-hours reading stored yet."}</Empty>}
        </Block>

        <Block title="Squeeze watch" status={`History ${squeezeHistory.registerId}: ${squeezeHistory.verdict}. The score is shown as context; it is not a call.`} tested={false} source={squeeze ? `Squeeze watch (FINRA short interest, Yahoo charts), ${squeeze.size} stocks scored` : squeezeLoading ? "Loading…" : "Not readable just now: the squeeze watch did not answer."} onGo={onGo} go={{ tab: "exploder", label: "Explosive stocks (squeeze watch)" }}>
          {squeezeRows.length ? (
            <ul className="divide-y divide-border">
              {squeezeRows.map((r) => (
                <li key={r.s} className="flex items-baseline justify-between gap-2 py-1">
                  <button type="button" className="font-mono hover:text-primary" onClick={() => onOpenSymbol?.(r.s)}>{r.s}</button>
                  <span className="text-xs text-muted">score {num(r.score) ? r.score.toFixed(1) : DASH} · DTC {num(r.si?.daysToCover) ? r.si!.daysToCover!.toFixed(1) : DASH} · {r.day ?? DASH}</span>
                </li>
              ))}
            </ul>
          ) : <Empty>{squeeze ? "No stock is on the squeeze watch this session." : "Not read yet."}</Empty>}
        </Block>

        <Block title="Explosive board: new entries" status={`Forward record ${BOARD.registerId}: ${explosive?.load?.tally?.verdict ?? "not read"}${explosive?.load?.tally?.note ? ` — ${explosive.load.tally.note}` : ""}. ${UNTESTED}`} source={board ? `Explosive board for ${board.day ?? DASH}, built ${at(board.builtAt)}` : explosive?.unavailable ? `Not readable: ${explosive.unavailable}` : "Loading…"} onGo={onGo} go={{ tab: "exploder", label: "Explosive stocks & assets" }}>
          {!board ? <Empty>{explosive ? "No board stored." : "Loading…"}</Empty>
            : !fresh?.basis ? <Empty>{lined.length} stocks with all three parts on the {board.day} board. New entries show from your next visit after another board day (this browser keeps the earlier list).</Empty>
            : fresh.fresh.length ? (
              <p>
                New since the {fresh.basis} board:{" "}
                {fresh.fresh.slice(0, 12).map((s, i) => (
                  <span key={s}>{i ? ", " : ""}<button type="button" className="font-mono hover:text-primary" onClick={() => onOpenSymbol?.(s)}>{s}</button></span>
                ))}
                {fresh.fresh.length > 12 ? ` and ${fresh.fresh.length - 12} more` : ""}.
              </p>
            ) : <Empty>No new entries since the {fresh.basis} board ({lined.length} on the list).</Empty>}
        </Block>

        <Block title="Under $10 movers outside the session" status={`History ${cheapStocksResults.registerId}: ${cheapPassed ? "an arm passed on history" : "no arm passed on history"}. These extended-hours moves are context. ${UNTESTED}`} source={ahSource} onGo={onGo} go={{ tab: "cheap", label: "Under $10" }}>
          {under10.length ? (
            <ul className="divide-y divide-border">
              {under10.map((r) => (
                <li key={r.s} className="flex items-baseline justify-between gap-2 py-1">
                  <button type="button" className="font-mono hover:text-primary" onClick={() => onOpenSymbol?.(r.s)}>{r.s}</button>
                  <span className="text-xs text-muted">{r.leg === "pre" ? "pre-market" : "after hours"} · {at(r.lastAt)}</span>
                  <span className={`font-mono ${tone(r.move)}`}>{signed(r.move)}</span>
                </li>
              ))}
            </ul>
          ) : <Empty>{view ? "No Under $10 stock has an extended-hours trade since the close." : "No after-hours reading stored yet."}</Empty>}
        </Block>

        <Block title="Coin drivers" status={`History ${cryptoDriversResults.registerId}: ${cryptoDriversResults.verdict} (${cryptoDriversResults.headline})`} source="Crypto drivers daily snapshot" onGo={onGo} go={{ tab: "crypto", label: "Crypto" }}>
          {(["BTC", "ETH", "SOL"] as const).map((c) => (
            <div key={c} className="py-1">
              <span className="mr-2 font-mono">{c}</span>
              <CoinDriverStrip coin={c} />
            </div>
          ))}
        </Block>

        <Block title="Catalysts in the next two sessions" status={`Scheduled dates are facts from their sources. Sizes are the expected move either way on the report, never a direction (${SIZE_LABEL}).`} source={idx ? `Catalyst index for ${idx.day}${idx.at ? `, company dates stored ${at(idx.at)}` : ", market-wide dates only"}${idx.refused ? "; Nasdaq refused this site" : ""}` : catalysts?.unavailable ? `Not readable: ${catalysts.unavailable}` : "Loading…"} onGo={onGo} go={{ tab: "econ", label: "Economy calendar" }}>
          {!upcoming ? <Empty>{catalysts?.unavailable ?? "Loading…"}</Empty> : (
            <>
              {upcoming.market.length ? (
                <ul>
                  {upcoming.market.slice(0, 8).map((c, i) => <li key={i} className="py-0.5">{chipText(c, idx!.day)} <span className="text-xs text-muted">· {c.title}</span></li>)}
                </ul>
              ) : <Empty>No market-wide event in the next two trading days.</Empty>}
              {big.list.length ? (
                <div className="mt-2">
                  <p className="text-xs font-semibold uppercase tracking-wider text-muted">Next big catalysts (largest expected earnings moves, 3 days)</p>
                  <ul>
                    {big.list.map((e) => (
                      <li key={`${e.symbol}-${e.date}`} className="py-0.5" title={`${SIZE_LABEL}.`}>
                        <span className="font-mono font-medium">{e.symbol}</span> {chipText(e.catalyst, idx!.day)}
                        {e.catalyst.confidence === "estimated" ? <span className="text-xs text-muted"> · date estimated</span> : null}
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}
              <p className="mt-2 text-xs text-muted">{upcoming.earnings.toLocaleString("en-US")} company earnings reports stored for the next two sessions{upcoming.mine.length ? `; on your watchlist: ${upcoming.mine.map((c) => c.title).join("; ")}` : "; none on your watchlist"}.</p>
            </>
          )}
        </Block>

        <Block title="Kalshi and Polymarket: biggest day moves" status={`A day move is a fact, not a forecast. ${UNTESTED}`} source={bets ? `Both exchanges' stored boards${betAsOf ? `, read ${at(betAsOf)}` : ""}${betFailed.length ? `; ${betFailed.join(" ")}` : ""}` : "Loading…"} onGo={onGo} go={{ tab: "bets", label: "Both exchanges" }}>
          {betRows.length ? (
            <ul className="divide-y divide-border">
              {betRows.map((b) => (
                <li key={`${b.venue}|${b.id}`} className="flex items-baseline justify-between gap-2 py-1">
                  <a href={b.url} target="_blank" rel="noreferrer" className="min-w-0 truncate hover:text-primary">{b.event}{b.outcome && b.outcome !== "Yes" ? ` · ${b.outcome}` : ""}</a>
                  <span className="shrink-0 text-xs text-muted">{b.venue === "kalshi" ? "Kalshi" : "Polymarket"} · {num(b.price) ? `${Math.round(b.price * 100)}¢` : DASH}</span>
                  <span className={`shrink-0 font-mono ${tone(b.changeDay)}`}>{pts(b.changeDay)}</span>
                </li>
              ))}
            </ul>
          ) : <Empty>{bets ? "No market moved two points or more on $500 a day of trading." : "Loading…"}</Empty>}
        </Block>
      </div>
    </section>
  );
}
