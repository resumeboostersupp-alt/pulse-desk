// The Live tab's second round (owner 2026-12-06: "keep upgrading the live tab also"): a lead that changes with the
// session, what changed in the last 15 or 60 minutes, market internals, SPY and QQQ intraday with VWAP and the day's
// release times, the explosive + Under $10 live strip, and BTC/ETH derivatives. Every block carries its source, a
// freshness stamp, "–" for anything missing and its method in a closed fold. Display only: nothing here changes a
// registered list or a score. Prices come from the live feeds the tab already streams; the stored figures from one
// server call every five minutes (loadLiveNowFn); crypto from the Crypto tab's existing kept reads.
import { liveLead } from "@/lib/tab-leads";
import { Boxed, View, usePageView } from "@/components/ui/page-views";
import { chartSummary } from "@/lib/chart-kit";
import { useEffect, useMemo, useRef, useState } from "react";
import { allBlank } from "@/lib/table-columns";
import { useServerFn } from "@tanstack/react-start";
import { ComposedChart, Line, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Panel, PanelHeader } from "@/components/ui/panel";
import { Fold } from "@/components/ui/fold";
import { Pill } from "@/components/ui/pill";
import { fmtSignedPct } from "@/components/ui/format";
import { CatalystChip, useCatalystIndex } from "@/components/catalysts";
import { AfterHoursLead } from "@/components/after-hours";
import { ageText } from "@/lib/live-hub";
import type { LivePrice } from "@/lib/use-live-prices";
import { SECTORS } from "@/lib/live-top";
import { catalystsFor, recordOfLite, type Catalyst } from "@/lib/catalysts";
import type { LiveNow } from "@/lib/live-now.functions";
import { NOW_EVERY_MS } from "@/lib/use-live-now";
import { loadCryptoDerivativesView, type CryptoDerivatives } from "@/lib/crypto-derivatives.functions";
import { loadLiveSweep2View, type LiveSweep2 } from "@/lib/free-sweep-2.functions";
import {
  addSnapshot,
  biggestMovers,
  catalystAt,
  cryptoLines,
  eveningEarnings,
  leadOf,
  liveBreadth,
  liveStrip,
  releaseText,
  rotation,
  termStructure,
  timeline,
  TIMELINE_WORD,
  usd,
  vwapSeries,
  windowMoves,
  type Px,
  type Snapshot,
  type StripSource,
  type TimelineItem,
} from "@/lib/live-now";

// The shared signed percent: a move that rounds to zero has no sign (it read "−0.00% 15 min").
const p2 = (x: number | null | undefined, digits = 2) => fmtSignedPct(x, digits);
const tone = (x: number | null | undefined) => (x == null ? "text-muted" : x > 0 ? "text-up" : x < 0 ? "text-down" : "text-muted");
const stamp = (ms: number | null | undefined, now: number) => (ms == null || !Number.isFinite(ms) ? "–" : `${ageText(Math.max(0, now - ms))} ago`);
const etTime = (ms: number) => new Date(ms).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone: "America/New_York" });
const price = (x: number | null | undefined) => (x == null || !Number.isFinite(x) ? "–" : x < 10 ? x.toFixed(2) : x.toLocaleString("en-US", { maximumFractionDigits: 2, minimumFractionDigits: 2 }));

function toPx(id: string, p: LivePrice | undefined): Px | null {
  return p ? { id, price: p.price, change: p.change, status: p.status, asOf: p.asOf } : null;
}

function Block({ label, eyebrow, title, line, children, method }: { label: string; eyebrow: string; title: string; line: React.ReactNode; children: React.ReactNode; method: React.ReactNode }) {
  return (
    <Panel label={label}>
      <PanelHeader eyebrow={eyebrow} title={title}>
        {line}
      </PanelHeader>
      {children}
      <Fold summary="How this is read" hint="method and sources" className="border-t border-border">
        <div className="space-y-1 text-sm text-muted">{method}</div>
      </Fold>
    </Panel>
  );
}

// ------------------------------------------------------------------ 1. the session lead

function SessionLead({ now, data, universe, prices, betMoves }: { now: number; data: LiveNow | null; universe: readonly Px[]; prices: ReadonlyMap<string, LivePrice>; betMoves: ReadonlyArray<{ event: string; outcome: string; from: number; to: number; move: number; url: string }> }) {
  const { lead, day, nextDay } = leadOf(now);
  const load = useCatalystIndex();
  const idx = load?.index;
  const explosive = useMemo(() => new Map((data?.explosive?.rows ?? []).map((r) => [r.symbol.toUpperCase(), r])), [data]);
  const pre = data?.premarket && data.premarket.day === day ? data.premarket : null;
  const preBy = useMemo(() => new Map((pre?.rows ?? []).map((r) => [r.symbol, r])), [pre]);
  const movers = biggestMovers(universe, 12);
  const earnings = useMemo(() => {
    if (!idx) return [] as Array<Catalyst & { who: string }>;
    const out: Array<Catalyst & { who: string }> = [];
    for (const [s, l] of Object.entries(idx.recs)) for (const c of catalystsFor({ from: day, rec: recordOfLite(s, l), days: 4, includeMarket: false })) if (c.kind === "earnings") out.push({ ...c, who: s });
    return eveningEarnings(out, day, nextDay).slice(0, 16);
  }, [idx, day, nextDay]);
  const nextCats = useMemo(() => (idx ? catalystsFor({ from: nextDay, rec: null, macro: idx.releases, days: 0 }) : []), [idx, nextDay]);

  const title = lead === "pre" ? "Pre-market: today's gappers" : lead === "regular" ? "Intraday movers" : lead === "after" ? "After hours: movers and tonight's earnings" : "Market shut: what's next";
  // The volume column shows the explosive board's relative volume; before the open no same-time volume is stored, so
  // it was a dash on every row: hidden when no row has one.
  const showVol = lead !== "pre" && !allBlank(movers, (m) => explosive.get(m.id)?.rvol);
  const moverTable = (gapWord: string) => (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[340px] text-sm">
        <thead className="text-left text-[11px] uppercase tracking-wider text-muted">
          <tr>
            <th className="px-4 py-1 font-medium sm:px-5">Stock</th>
            <th className="px-2 py-1 text-right font-medium">Price</th>
            <th className="px-2 py-1 text-right font-medium">{gapWord}</th>
            {showVol && <th className="px-2 py-1 text-right font-medium">Volume vs usual</th>}
            <th className="px-2 py-1 font-medium">Next catalyst</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-border">
          {movers.length ? (
            movers.map((m) => {
              const ex = explosive.get(m.id);
              const ps = preBy.get(m.id);
              return (
                <tr key={m.id}>
                  <td className="px-4 py-1 font-mono sm:px-5">{m.id}{ps ? <span className="ml-1 text-[10px] text-primary" title={`IEX pre-market trade ${ps.multiple.toFixed(1)}x its usual daily move`}>{ps.multiple.toFixed(1)}x</span> : null}</td>
                  <td className="px-2 py-1 text-right tabular-nums">{price(m.price)}</td>
                  <td className={`px-2 py-1 text-right tabular-nums ${tone(m.change)}`}>{p2(m.change)}</td>
                  {showVol && <td className="px-2 py-1 text-right tabular-nums text-muted" title={ex?.rvol != null ? `From the explosive board (${ex.rvolBasis === "50d" ? "day volume against its 50-session average" : "stored sessions"}), as of ${data?.explosive?.day ?? "–"}` : "No same-time-of-day volume is stored"}>{ex?.rvol != null ? `${ex.rvol.toFixed(1)}x` : "–"}</td>}
                  <td className="px-2 py-1"><CatalystChip symbol={m.id} /></td>
                </tr>
              );
            })
          ) : (
            <tr><td colSpan={showVol ? 5 : 4} className="px-4 py-2 text-muted sm:px-5">No stock in the monitor has a price yet.</td></tr>
          )}
        </tbody>
      </table>
    </div>
  );

  return (
    <Block
      label="Session lead"
      eyebrow={lead === "closed" ? `Next session ${nextDay}` : "This session"}
      title={title}
      line={<><span className="block min-h-[5rem] font-medium text-fg sm:min-h-[2.5rem]" data-tab-lead="">{liveLead(universe, lead === "closed") ?? (universe.length ? `Reading the first of ${universe.length} stocks' prices…` : "")}</span>{universe.length ? `Newest price ${stamp(Math.max(...universe.map((u) => u.asOf ?? 0)) || null, now)}.` : "Waiting for the monitor's prices…"}{pre ? ` IEX pre-market scan ${stamp(Date.parse(pre.at), now)}: ${pre.traded} of ${pre.asked} traded.` : ""}</>}
      method={
        <>
          <p>Moves are the day change from the previous close, as the live feed gives it (Yahoo's stream, the same feed as the monitor below), over every stock the monitor carries. Before the open that change is the pre-market gap; after the close it includes the regular session's move.</p>
          <p>The small "2.6x" mark is the collector's before-the-open scan (Alpaca, IEX trades only, from 8:00 ET): the gap against the stock's own usual daily move. Pre-market volume is not carried by any feed read here and shows –.</p>
          <p>Relative volume is the explosive board's figure for the day it was built (day volume against the 50-session average), not same-time-of-day volume, which the site does not store; – for any stock not on that board.</p>
          <p>Earnings dates are the catalyst store's (company and vendor dates, with their confidence). Nothing here is a pick or a forecast.</p>
          <p>Outside regular trading hours the lead also carries the after-hours and pre-market block: each stock's last extended trade against the close (Yahoo's five-minute bars from the close to 20:00 and 04:00 to the open, read by the collector), in units of its usual daily move, with IEX volume where read, the overnight backdrop and the futures-implied open for SPY and QQQ. Its own fold has the method and the history test.</p>
        </>
      }
    >
      {lead === "pre" || lead === "regular" ? moverTable(lead === "pre" ? "Gap" : "Day") : null}
      {lead === "after" ? (
        <>
          {moverTable("From prev. close")}
          <EarningsList rows={earnings} day={day} loading={!load} />
        </>
      ) : null}
      {lead === "closed" ? (
        <div className="grid gap-px bg-border sm:grid-cols-2">
          <div className="bg-surface px-4 py-2 sm:px-5">
            <p className="text-xs font-semibold uppercase tracking-wider text-muted">Next trading day's market-wide dates</p>
            <ul className="mt-1 space-y-0.5 text-sm">
              {nextCats.length ? nextCats.slice(0, 8).map((c, i) => <li key={i}><span className="text-muted tabular-nums">{c.time ?? "–"}</span> {c.title}</li>) : <li className="text-muted">{load ? "– Nothing market-wide scheduled." : "Loading…"}</li>}
            </ul>
            <EarningsList rows={earnings} day={day} loading={!load} bare />
          </div>
          <div className="bg-surface px-4 py-2 sm:px-5">
            <p className="text-xs font-semibold uppercase tracking-wider text-muted">Crypto trades through the weekend</p>
            <ul className="mt-1 space-y-0.5 text-sm">
              {["BTC-USD", "ETH-USD"].map((id) => {
                const p = prices.get(id);
                return <li key={id} className="flex gap-2"><span className="w-20 font-mono">{id.replace("-USD", "")}</span><span className="tabular-nums">{price(p?.price)}</span><span className={`tabular-nums ${tone(p?.change)}`}>{p2(p?.change)} 24 h</span></li>;
              })}
            </ul>
            <p className="mt-2 text-xs font-semibold uppercase tracking-wider text-muted">Prediction markets moving (last hour)</p>
            <ul className="mt-1 space-y-0.5 text-sm">
              {betMoves.length ? betMoves.slice(0, 4).map((m, i) => <li key={i} className="truncate">{m.event}{m.outcome ? <span className="text-muted"> · {m.outcome}</span> : null} <span className={`tabular-nums ${tone(m.move)}`}>{m.move > 0 ? "+" : ""}{Math.round(m.move * 100)}¢</span></li>) : <li className="text-muted">– No tracked market moved in the last hour.</li>}
            </ul>
          </div>
        </div>
      ) : null}
      {lead !== "regular" ? <AfterHoursLead now={now} prices={prices} /> : null}
    </Block>
  );
}

function EarningsList({ rows, day, loading, bare = false }: { rows: ReadonlyArray<Catalyst & { who: string }>; day: string; loading: boolean; bare?: boolean }) {
  return (
    <div className={bare ? "mt-2" : "border-t border-border px-4 py-2 sm:px-5"}>
      <p className="text-xs font-semibold uppercase tracking-wider text-muted">Tonight's and next trading day's earnings</p>
      <ul className="mt-1 flex flex-wrap gap-x-4 gap-y-0.5 text-sm">
        {rows.length ? rows.map((r) => <li key={`${r.who}-${r.date}`}><strong className="font-mono">{r.who}</strong> <span className="text-muted">{r.date === day ? "tonight" : r.date} {r.time === "before the open" ? "before the open" : r.time === "after the close" ? "after the close" : ""} · {r.confidence}</span></li>) : <li className="text-muted">{loading ? "Loading…" : "– None stored."}</li>}
      </ul>
    </div>
  );
}

// ------------------------------------------------------------------ 2. what changed

function WhatChanged({ now, data, snaps, current, minutesOpen }: { now: number; data: LiveNow | null; snaps: readonly Snapshot[]; current: ReadonlyMap<string, number>; minutesOpen: number }) {
  const [win, setWin] = useState<15 | 60>(15);
  const load = useCatalystIndex();
  const idx = load?.index;
  const items = useMemo(() => {
    const wm = windowMoves(snaps, current, now, win, 8);
    const moves: TimelineItem[] = wm.moves.map((m) => ({ at: now, kind: "move", symbol: m.id, text: `${m.id} ${p2(m.move)} ${wm.full ? `in ${win} min` : `since ${etTime(wm.since ?? now)} ET`} (${price(m.from)} → ${price(m.to)})`, tone: m.move > 0 ? "up" : "down" }));
    const halts: TimelineItem[] = (data?.halts ?? []).map((h) => ({ at: Date.parse(h.at), kind: "halt", symbol: h.symbol, text: `${h.symbol} halted: ${h.words}${h.resumed ? " · restart posted" : ""}`, tone: "down" }));
    const flow: TimelineItem[] = (data?.flow?.calls ?? []).map((c) => ({ at: Date.parse(c.readAt), kind: "flow", symbol: c.symbol, text: `${c.symbol} ${c.strike} call ${c.expiry} · ${usd(c.premium)} · ${c.volume.toLocaleString("en-US")} traded vs ${c.openInterest == null ? "–" : c.openInterest.toLocaleString("en-US")} open · ${c.flags.join(", ")}`, tone: "up" }));
    const releases: TimelineItem[] = idx
      ? catalystsFor({ from: idx.day, rec: null, macro: idx.releases, days: 0 })
          .filter((c) => c.scope === "macro")
          .map((c) => ({ c, at: catalystAt(c.date, c.time) }))
          .filter((x): x is { c: Catalyst; at: number } => x.at != null)
          .map(({ c, at }) => ({ at, kind: "release" as const, symbol: null, ...releaseText(c.title, null, null) }))
      : [];
    const sqAt = data?.squeezeNew?.at ? Date.parse(data.squeezeNew.at) : NaN;
    const squeeze: TimelineItem[] = (data?.squeezeNew?.events ?? []).map((e) => ({ at: sqAt, kind: "squeeze", symbol: e.symbol, text: e.title, tone: "muted" }));
    const alertAt = data?.alerts?.at ? Date.parse(data.alerts.at) : NaN;
    const alerts: TimelineItem[] = (data?.alerts?.events ?? []).slice(0, 6).map((e) => ({ at: alertAt, kind: "alert", symbol: e.symbol, text: `${e.symbol}: ${e.title}`, tone: "muted" }));
    return timeline([moves, halts, flow, squeeze, releases, alerts], now, win);
  }, [snaps, current, now, win, data, idx]);
  const counts = items.reduce<Record<string, number>>((a, i) => ((a[i.kind] = (a[i.kind] ?? 0) + 1), a), {});
  return (
    <Block
      label="What changed"
      eyebrow="Timeline"
      title={`What changed in the last ${win} minutes`}
      line={
        <span className="flex flex-wrap items-center gap-2">
          {[15, 60].map((m) => (
            <button key={m} type="button" onClick={() => setWin(m as 15 | 60)} className={`rounded border px-2 py-0.5 text-xs ${win === m ? "border-primary text-primary" : "border-border"}`} aria-pressed={win === m}>{m} min</button>
          ))}
          <span>Store read {data ? stamp(Date.parse(data.at), now) : "–"}; this page has watched prices for {minutesOpen} min.</span>
        </span>
      }
      method={
        <>
          <p>Moves: each price now against the one this page saw {win} minutes ago (a snapshot a minute is kept in the browser, so a page open for less time compares with when it opened and says so). Moves under 0.5% are left out.</p>
          <p>Halts: Nasdaq Trader's public halt feed as the collector stored it (read every five minutes in trading hours). Big calls: the options-flow collector's flagged calls from Nasdaq's delayed chains, stamped with when that chain was read; untested, in no score. Alerts: the day's alert events, stamped when the board wrote them.</p>
          <p>Economic releases appear at their scheduled time. The actual figure and the consensus are not read on this tab (consensus is not free to read here), so both and the surprise sign show –.</p>
          <p>Squeeze watch: stocks that joined the short-squeeze watch (or showed momentum while on it) when the collector last built it, stamped with that time. Early warning, not a forecast: most heavily shorted stocks don't squeeze.</p>
        </>
      }
    >
      <p className="px-4 pt-2 text-xs text-muted sm:px-5">{(["move", "halt", "flow", "squeeze", "release", "alert"] as const).map((k) => `${k === "squeeze" ? "Squeeze watch" : `${TIMELINE_WORD[k]}s`} ${counts[k] ?? 0}`).join(" · ")}</p>
      <Boxed label="What changed, newest first" max={50}>
      <ul className="divide-y divide-border">
        {items.length ? (
          items.slice(0, 24).map((i, n) => (
            <li key={n} className="flex flex-wrap items-baseline gap-x-2 px-4 py-1.5 text-sm sm:px-5">
              <span className="w-16 shrink-0 text-xs tabular-nums text-muted">{etTime(i.at)}</span>
              <Pill tone={i.kind === "halt" ? "down" : i.kind === "flow" ? "accent" : "muted"}>{TIMELINE_WORD[i.kind]}</Pill>
              <span className={`min-w-0 flex-1 ${i.tone === "up" ? "text-up" : i.tone === "down" ? "text-down" : ""}`}>{i.text}</span>
            </li>
          ))
        ) : (
          <li className="px-4 py-2 text-sm text-muted sm:px-5">– Nothing in the last {win} minutes.</li>
        )}
      </ul>
      </Boxed>
    </Block>
  );
}

// ------------------------------------------------------------------ 3. internals

function Internals({ now, data, universe, prices }: { now: number; data: LiveNow | null; universe: readonly Px[]; prices: ReadonlyMap<string, LivePrice> }) {
  const lb = liveBreadth(universe);
  const sb = data?.breadth ?? null;
  const ts = termStructure(prices.get("^VIX")?.price, prices.get("^VIX3M")?.price);
  const pc = data?.flow?.putCall;
  const spark = data?.intraday.data?.sectors ?? {};
  // One source for both sides of "Day": live changes when SPY has a live price, the stored intraday sparks otherwise
  // (accuracy round 2: a stored sector change was being set against SPY's live change).
  const spyLive = prices.get("SPY")?.change ?? null;
  const useLive = spyLive != null && Number.isFinite(spyLive);
  const rot = rotation(
    SECTORS.map((s) => ({ id: s.id, label: s.label, today: (useLive ? prices.get(s.id)?.change : spark[s.id]?.today) ?? null, five: spark[s.id]?.five ?? null })),
    { today: useLive ? spyLive : spark.SPY?.today ?? null, five: spark.SPY?.five ?? null },
  );
  // pipeline10: the change starts from a close Yahoo's answer left out; SPY's own counts too, as both sides use it.
  const storedNote = (id: string, k: "today" | "five") => {
    const from = [id, "SPY"].flatMap((s) => (spark[s]?.stored?.[k] ? [`${s}: ${spark[s].stored![k]}`] : []));
    return from.length ? `${from.join("; ")}. Yahoo's daily answer left that session out.` : undefined;
  };
  const cell = (label: string, value: React.ReactNode, sub: React.ReactNode) => (
    <div className="min-w-0 bg-surface px-3 py-2">
      <p className="truncate text-[11px] uppercase tracking-wider text-muted">{label}</p>
      <p className="font-mono text-sm tabular-nums">{value}</p>
      <p className="text-[10px] text-muted">{sub}</p>
    </div>
  );
  return (
    <Block
      label="Market internals"
      eyebrow="Internals"
      title="Breadth, fear curve, put/call, rotation"
      line={<>Live breadth from the monitor's stocks; stored breadth {sb ? `for ${sb.day}, worked out ${stamp(Date.parse(sb.at), now)}` : "–"}.</>}
      method={
        <>
          <p>Live advancers and decliners: every stock the monitor below carries with a price, by its day change on the live feed. Stored breadth: the site's screened universe (table screen_days) for its last stored session: up and down by that day's return, the share closing above its own 50-session average (stocks with 50 sessions only; the store keeps only a few sessions per stock, so where none has 50 the cell shows the share up over the scan's stored 20-session change instead), and new 52-week closing highs and lows (a close above or below every close in the year before; stocks with at least 240 earlier sessions). A split can show as a false new low. Worked out at most once an hour.</p>
          <p>VIX against VIX3M: both from Yahoo's stream. Under 1 is the usual shape (3-month fear above 30-day); over 1 means near-term fear is higher. Put/call: puts against calls by estimated premium and by volume, summed over the option chains the options-flow collector read today (about 60 stocks), not the whole market.</p>
          <p>Sector rotation: each Select Sector SPDR fund's change minus SPY's, today (live) and over five sessions (daily closes from Yahoo's charts, kept five minutes). Context only; none of it is a tested signal.</p>
        </>
      }
    >
      <div className="grid grid-cols-2 gap-px bg-border sm:grid-cols-4">
        {cell("Advancers / decliners (live)", lb.counted ? `${lb.up} / ${lb.down}` : "–", lb.counted ? `${p2(lb.shareUp, 0).replace("+", "")} up of ${lb.counted}` : "no prices yet")}
        {cell("Advancers / decliners (stored)", sb ? `${sb.up} / ${sb.down}` : "–", sb ? `${sb.stocks} stocks, ${sb.day}` : "–")}
        {sb?.above50 == null && sb?.up20 != null
          ? cell("Up over 20 sessions", `${(sb.up20 * 100).toFixed(0)}%`, `of ${sb.counted20 ?? 0} stocks, to ${sb.day}`)
          : cell("Above 50-day average", sb?.above50 != null ? `${(sb.above50 * 100).toFixed(0)}%` : "–", sb ? (sb.counted50 ? `of ${sb.counted50} stocks` : "needs 50 stored sessions per stock; not kept yet") : "–")}
        {sb?.highWindow === "63"
          ? cell("New 3-month highs / lows", `${sb.highs} / ${sb.lows}`, `of ${sb.counted52} stocks, 63-session closes (a year is not stored)`)
          : cell("New 52-week highs / lows", sb ? `${sb.highs} / ${sb.lows}` : "–", sb ? `of ${sb.counted52} with a year` : "–")}
        {cell("VIX / VIX3M", ts ? ts.ratio.toFixed(2) : "–", ts ? ts.words : `VIX ${price(prices.get("^VIX")?.price)} · VIX3M ${price(prices.get("^VIX3M")?.price)}`)}
        {cell("Put/call by premium", pc?.byPremium != null ? pc.byPremium.toFixed(2) : "–", pc ? `${pc.chains} chains read ${data?.flow?.day ?? "–"}` : "–")}
        {cell("Put/call by volume", pc?.byVolume != null ? pc.byVolume.toFixed(2) : "–", data?.flow?.readAt ? `newest chain ${stamp(Date.parse(data.flow.readAt), now)}` : "–")}
        {cell("Five-session closes", data?.intraday.readAt ? stamp(Date.parse(data.intraday.readAt), now) : "–", data?.intraday.note ?? data?.intraday.source ?? "–")}
      </div>
      <div className="overflow-x-auto border-t border-border">
        <table className="w-full min-w-[320px] text-sm">
          <thead className="text-left text-[11px] uppercase tracking-wider text-muted">
            <tr><th className="px-4 py-1 font-medium sm:px-5">Sector vs SPY</th><th className="px-2 py-1 text-right font-medium" title="Today while the market trades; the last session's when it is shut">Day</th><th className="px-2 py-1 text-right font-medium">5 trading days</th></tr>
          </thead>
          <tbody className="divide-y divide-border">
            {rot.map((r) => (
              <tr key={r.id}><td className="px-4 py-1 sm:px-5">{r.label} <span className="text-xs text-muted">{r.id}</span></td><td className={`px-2 py-1 text-right tabular-nums ${tone(r.today)}`} title={useLive ? undefined : storedNote(r.id, "today")}>{p2(r.today)}</td><td className={`px-2 py-1 text-right tabular-nums ${tone(r.five)}`} title={storedNote(r.id, "five")}>{p2(r.five)}{storedNote(r.id, "five") ? <span className="ml-0.5 text-muted">·</span> : null}</td></tr>
            ))}
          </tbody>
        </table>
      </div>
    </Block>
  );
}

// ------------------------------------------------------------------ 4. intraday charts

function IntradayCharts({ now, data, releases }: { now: number; data: LiveNow | null; releases: ReadonlyArray<{ at: number; title: string }> }) {
  const feed = data?.intraday;
  const charts = feed?.data?.charts ?? [];
  return (
    <Block
      label="Intraday SPY and QQQ"
      eyebrow="Intraday"
      title="SPY and QQQ today, with VWAP"
      line={<>{feed?.readAt ? `Five-minute bars read ${stamp(Date.parse(feed.readAt), now)} from ${feed.source}.` : "–"} {feed?.note ?? ""}</>}
      method={
        <>
          <p>Five-minute bars of the regular session from Yahoo's chart endpoint (query1.finance.yahoo.com, the host the site already reads for charts), kept for five minutes and shared by every viewer; a refusal pauses the read for a day. The dashed level is the previous close.</p>
          <p>VWAP is the volume-weighted average of each bar's typical price ((high + low + close) / 3) from the first bar. Vertical marks are the day's scheduled economic releases from the catalyst store. Context only.</p>
        </>
      }
    >
      <div className="grid gap-px bg-border sm:grid-cols-2">
        {["SPY", "QQQ"].map((s) => {
          const c = charts.find((x) => x.symbol === s);
          if (!c) return <div key={s} className="bg-surface px-4 py-6 text-sm text-muted sm:px-5">{s}: – no bars read.</div>;
          const vw = vwapSeries(c.bars);
          const rows = c.bars.map((b, i) => ({ t: b.t, c: b.c, vwap: vw[i] }));
          const last = c.bars[c.bars.length - 1];
          const lo = c.bars[0].t, hi = Math.max(last.t, c.regular?.end ?? last.t);
          const marks = releases.filter((r) => r.at >= lo && r.at <= hi);
          const chg = c.prevClose ? last.c / c.prevClose - 1 : null;
          const lastVw = vw[vw.length - 1];
          return (
            <div key={s} className="min-w-0 bg-surface px-2 py-2">
              <p className="px-2 text-sm"><strong>{s}</strong> <span className="tabular-nums">{price(last.c)}</span> <span className={`tabular-nums ${tone(chg)}`}>{p2(chg)}</span> <span className="text-xs text-muted">VWAP {price(lastVw)} · {lastVw != null ? (last.c >= lastVw ? "above" : "below") : "–"} · last bar {new Date(last.t).toLocaleString("en-US", { weekday: "short", hour: "numeric", minute: "2-digit", timeZone: "America/New_York" })} ET</span></p>
              <div className="h-40 w-full" role="group" aria-label={`${s} today with its VWAP: ${chartSummary(rows.map((r) => ({ t: r.t, v: r.c })), { unit: "price", tz: "America/New_York" }) ?? "too few bars"}`}>
                <ResponsiveContainer width="100%" height="100%">
                  <ComposedChart data={rows} margin={{ top: 6, right: 4, left: 0, bottom: 0 }}>
                    <XAxis dataKey="t" type="number" scale="time" domain={[lo, hi]} tick={{ fontSize: 10, fill: "var(--color-muted)" }} tickFormatter={(t: number) => etTime(t)} minTickGap={40} />
                    <YAxis domain={["auto", "auto"]} orientation="right" width={44} tick={{ fontSize: 10, fill: "var(--color-muted)" }} tickFormatter={(v: number) => v.toFixed(0)} />
                    <Tooltip labelFormatter={(t) => `${etTime(Number(t))} ET`} formatter={(v) => (typeof v === "number" ? v.toFixed(2) : String(v))} contentStyle={{ background: "var(--color-surface)", border: "1px solid var(--color-border)", fontSize: 12 }} />
                    {c.prevClose != null && <ReferenceLine y={c.prevClose} stroke="var(--color-muted)" strokeDasharray="3 3" />}
                    {marks.map((m, i) => <ReferenceLine key={i} x={m.at} stroke="var(--color-primary)" strokeDasharray="2 3" label={{ value: m.title.slice(0, 14), position: "insideTopLeft", fontSize: 9, fill: "var(--color-muted)" }} />)}
                    <Line dataKey="c" name="Price" stroke="var(--color-chart-price)" dot={false} strokeWidth={1.5} isAnimationActive={false} />
                    <Line dataKey="vwap" name="VWAP" stroke="var(--color-primary)" dot={false} strokeWidth={1.25} strokeDasharray="4 2" isAnimationActive={false} connectNulls />
                  </ComposedChart>
                </ResponsiveContainer>
              </div>
            </div>
          );
        })}
      </div>
    </Block>
  );
}

// ------------------------------------------------------------------ 5. explosive + Under $10 strip

function LiveStrip({ now, data, prices }: { now: number; data: LiveNow | null; prices: ReadonlyMap<string, LivePrice> }) {
  const sources: StripSource[] = [
    ...(data?.explosive?.rows ?? []).map((r) => ({ symbol: r.symbol, list: "Explosive" as const, rvol: r.rvol, rvolBasis: r.rvolBasis, listPrice: r.price })),
    ...(data?.under10?.rows ?? []).map((r) => ({ symbol: r.symbol, list: "Under $10" as const, rvol: r.volumeMultiple, rvolBasis: "volume multiple", listPrice: r.close })),
  ];
  const px = new Map<string, Px>();
  for (const s of sources) {
    const p = toPx(s.symbol.toUpperCase(), prices.get(s.symbol.toUpperCase()));
    if (p) px.set(p.id, p);
  }
  const rows = liveStrip(sources, px, new Map(Object.entries(data?.squeeze ?? {})), 10);
  return (
    <Block
      label="Explosive and Under $10 live"
      eyebrow="Live strip"
      title="Explosive + Under $10, moving now"
      line={<>Explosive board {data?.explosive?.day ?? "–"}{data?.explosive?.builtAt ? ` (built ${stamp(Date.parse(data.explosive.builtAt), now)})` : ""} · Under $10 lists {data?.under10?.day ?? "–"}. Prices live.</>}
      method={
        <>
          <p>The first 40 rows of the explosive board and the newest Under $10 lists (both arms), priced live from the same stream as the monitor and sorted by the size of today's move. A stock on both lists says so.</p>
          <p>Volume vs usual is each list's own figure for the day it was built: the explosive board's day volume against its 50-session average, or the Under $10 list's volume multiple. Squeeze is the short-squeeze watch's stage chips: how many of its five stages are on and the furthest one (accumulation, supply constraint, catalyst, initiation, acceleration), and whether the stock is on the watch; – when the watch has no row for it. Untested as shown here, in no score. Next catalyst from the catalyst store. The lists are what their registered tests say they are; this strip only re-sorts them by today's move and changes nothing in them.</p>
        </>
      }
    >
      <div className="overflow-x-auto">
        <table className="w-full min-w-[360px] text-sm">
          <thead className="text-left text-[11px] uppercase tracking-wider text-muted">
            <tr><th className="px-4 py-1 font-medium sm:px-5">Stock</th><th className="px-2 py-1 text-right font-medium">Price</th><th className="px-2 py-1 text-right font-medium">Day</th><th className="px-2 py-1 text-right font-medium">Volume vs usual</th><th className="px-2 py-1 font-medium">Squeeze</th><th className="px-2 py-1 font-medium">Next catalyst</th></tr>
          </thead>
          <tbody className="divide-y divide-border">
            {rows.length ? rows.map((r) => (
              <tr key={r.symbol}>
                <td className="px-4 py-1 sm:px-5"><span className="font-mono">{r.symbol}</span> <span className="text-[10px] text-muted">{r.lists}</span></td>
                <td className="px-2 py-1 text-right tabular-nums">{price(r.price)}</td>
                <td className={`px-2 py-1 text-right tabular-nums ${tone(r.change)}`}>{p2(r.change)}</td>
                <td className="px-2 py-1 text-right tabular-nums text-muted" title={r.rvolBasis ?? undefined}>{r.rvol != null ? `${r.rvol.toFixed(1)}x` : "–"}</td>
                <td className="px-2 py-1 text-xs text-muted">{r.squeeze ?? "–"}</td>
                <td className="px-2 py-1"><CatalystChip symbol={r.symbol} /></td>
              </tr>
            )) : <tr><td colSpan={6} className="px-4 py-2 text-muted sm:px-5">{data ? "– Neither list is stored yet." : "Loading…"}</td></tr>}
          </tbody>
        </table>
      </div>
    </Block>
  );
}

// ------------------------------------------------------------------ 6. crypto

function CryptoLive({ now, prices, moves15 }: { now: number; prices: ReadonlyMap<string, LivePrice>; moves15: ReadonlyMap<string, number> }) {
  const fetchD = useServerFn(loadCryptoDerivativesView);
  const fetchL = useServerFn(loadLiveSweep2View);
  const [d, setD] = useState<CryptoDerivatives | null | undefined>(undefined);
  const [l, setL] = useState<LiveSweep2 | null | undefined>(undefined);
  useEffect(() => {
    let cancel = false;
    const go = () => {
      fetchD().then((x) => !cancel && setD(x)).catch(() => !cancel && setD(null));
      fetchL().then((x) => !cancel && setL(x)).catch(() => !cancel && setL(null));
    };
    go();
    const id = window.setInterval(go, NOW_EVERY_MS);
    return () => {
      cancel = true;
      window.clearInterval(id);
    };
  }, [fetchD, fetchL]);
  const lines = cryptoLines(d?.funding.data, d?.okx.data, d?.kraken.data, l?.liquidations.data);
  const src = (f: { source: string; readAt: string | null; note: string | null } | undefined) => (f ? `${f.source} ${f.readAt ? stamp(Date.parse(f.readAt), now) : "–"}${f.note ? ` (${f.note})` : ""}` : "–");
  return (
    <Block
      label="Crypto live"
      eyebrow="Crypto"
      title="Bitcoin and ether: funding, open interest, forced closes"
      line={d === undefined ? "Loading…" : <>Funding {src(d?.funding)} · Kraken {src(d?.kraken)} · OKX {src(d?.okx)} · liquidations {src(l?.liquidations)}</>}
      method={
        <>
          <p>The Crypto tab's existing kept reads, no new host: funding per 8 hours by venue from Hyperliquid's cross-venue read and Kraken Futures; open interest in dollars from Kraken's perpetual (OKX's when Kraken has none) and its change against a week ago from OKX's daily statistics; forced closes (liquidations) on OKX's BTC and ETH perpetuals, longs against shorts, over the span of the last 100 read.</p>
          <p>"Liquidation-sized" marks a window with one forced close of {usd(1_000_000)} or more, or {usd(10_000_000)} in all: a display threshold, not a tested signal. The 15-minute move is from this page's own snapshots of Coinbase's live price.</p>
        </>
      }
    >
      <div className="grid gap-px bg-border sm:grid-cols-2">
        {lines.map((c) => {
          const p = prices.get(`${c.coin}-USD`);
          const m15 = moves15.get(`${c.coin}-USD`);
          return (
            <div key={c.coin} className="min-w-0 bg-surface px-4 py-2 text-sm sm:px-5">
              <p className="flex flex-wrap items-baseline gap-x-2"><strong>{c.coin}</strong><span className="tabular-nums">{price(p?.price)}</span><span className={`tabular-nums ${tone(p?.change)}`}>{p2(p?.change)} 24 h</span><span className={`text-xs tabular-nums ${tone(m15)}`}>{p2(m15)} 15 min</span>{c.big && <Pill tone="down">Liquidation-sized</Pill>}</p>
              <p className="text-xs text-muted">Funding (8 h): {c.funding.length ? c.funding.map((f) => `${f.venue} ${p2(f.rate8h, 4)}`).join(" · ") : "–"}</p>
              <p className="text-xs text-muted">Open interest {usd(c.oiUsd)}{c.oiVenue ? ` (${c.oiVenue})` : ""} · week {p2(c.oiChangeWeek, 1)}{c.oiChangeWeek != null ? " (OKX)" : ""}</p>
              <p className="text-xs text-muted">{c.liq ? `Forced closes over ${c.liq.minutes} min: longs ${usd(c.liq.longUsd)}, shorts ${usd(c.liq.shortUsd)}; largest ${usd(c.liq.largestUsd)} ${c.liq.largestSide ?? ""}${c.liq.newest ? `, newest ${stamp(Date.parse(c.liq.newest), now)}` : ""}` : "Forced closes: –"}</p>
            </div>
          );
        })}
      </div>
    </Block>
  );
}

// ------------------------------------------------------------------ all blocks

/**
 * The second-round blocks. `prices` is the top's live map (pulse, sectors, VIX3M, the strip's symbols); `universe` is
 * every stock the monitor below carries, priced by the monitor's own stream (none until it has loaded).
 */
export function LiveNowBlocks({ now, data, unavailable, prices, universe, betMoves }: { now: number; data: LiveNow | null; unavailable: string | null; prices: ReadonlyMap<string, LivePrice>; universe: readonly Px[]; betMoves: ReadonlyArray<{ event: string; outcome: string; from: number; to: number; move: number; url: string }> }) {
  // One snapshot a minute of every price seen, for the timeline's moves.
  const snaps = useRef<Snapshot[]>([]);
  const opened = useRef(Date.now());
  const current = useMemo(() => {
    const m = new Map<string, number>();
    for (const u of universe) if (u.status !== "waiting") m.set(u.id, u.price);
    for (const [id, p] of prices) m.set(id, p.price);
    return m;
  }, [universe, prices]);
  useEffect(() => {
    if (current.size) snaps.current = addSnapshot(snaps.current, { at: now, prices: new Map(current) });
  }, [now, current]);
  const moves15 = useMemo(() => new Map(windowMoves(snaps.current, current, now, 15, 50, 0).moves.map((m) => [m.id, m.move])), [current, now]);
  const load = useCatalystIndex();
  const releases = useMemo(() => {
    const idx = load?.index;
    if (!idx) return [];
    return catalystsFor({ from: idx.day, rec: null, macro: idx.releases, days: 0 })
      .filter((c) => c.scope === "macro")
      .map((c) => ({ at: catalystAt(c.date, c.time), title: c.title }))
      .filter((x): x is { at: number; title: string } => x.at != null);
  }, [load]);
  const { all } = usePageView();
  return (
    <div className="space-y-4">
      {unavailable && <p className="text-sm text-down">{unavailable}</p>}
      <View k="now" className="space-y-4">
      <SessionLead now={now} data={data} universe={universe} prices={prices} betMoves={betMoves} />
      </View>
      {/* nav2c: "Right now" keeps the lead and what changed; the internals open with the charts. On Everything the two sit side by side as before. */}
      <View k="now tape">
      <div className={all ? "grid gap-4 lg:grid-cols-2" : undefined}>
        <View k="now"><WhatChanged now={now} data={data} snaps={snaps.current} current={current} minutesOpen={Math.round((now - opened.current) / 60_000)} /></View>
        <View k="tape"><Internals now={now} data={data} universe={universe} prices={prices} /></View>
      </div>
      </View>
      <View k="tape" className="space-y-4">
      <IntradayCharts now={now} data={data} releases={releases} />
      <div className="grid gap-4 lg:grid-cols-2">
        <LiveStrip now={now} data={data} prices={prices} />
        <CryptoLive now={now} prices={prices} moves15={moves15} />
      </div>
      </View>
    </div>
  );
}
