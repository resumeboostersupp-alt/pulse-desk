import { CongressChip } from "@/components/congress-trades";
// Buying windows: one card per instrument with an open window from a signal whose registered test passed, sorted by
// tested evidence; filters, a calendar strip of windows by week, the forward record's tally, and the tests that are
// shown only as context. Everything comes from the collector's "buying windows" row (src/lib/buying-windows.server.ts);
// the live price comes from the tab's shared stream and is never stored. Not advice: no orders, no sizes.
import { useEffect, useMemo, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { loadBuyingWindowsView, type WindowsLoad, type WindowsStore } from "@/lib/buying-windows.functions";
import {
  CLOSE_WORDS,
  MISSING,
  NO_FILTERS,
  barFraction,
  cardsOf,
  passesFilters,
  pctWords,
  positionIn,
  shareWords,
  shortDate,
  signalDef,
  timeLeftWords,
  weekOf,
  weekStrip,
  type Card,
  type Evidence,
  type Filters,
  type Leg,
  type Position,
  type WindowKind,
  type Zone,
} from "@/lib/buying-windows";
import { sessionsBetween } from "@/lib/nyse-calendar";
import { useLivePrices } from "@/lib/use-live-prices";
import { Panel, PanelHeader, PanelLink } from "@/components/ui/panel";
import { Fold } from "@/components/ui/fold";
import { Pill, type PillTone } from "@/components/ui/pill";
import { WatchStar, type WatchKind } from "@/components/watch-star";
import { EarningsWindowChip } from "@/components/catalysts";

export type WindowZone = { low: number; top: number; past: number; anchor: number; label: string };
export type OpenWindow = (symbol: string, name: string | null, kind: WatchKind, zone: WindowZone | null) => void;

const WATCH_KIND: Record<WindowKind, WatchKind> = { stock: "equity", fund: "equity", future: "futures", coin: "crypto" };
const LIVE_KIND = { stock: "stock", fund: "fund", future: "future", coin: "coin" } as const;
const KIND_WORDS: Record<WindowKind, string> = { stock: "Stock", fund: "Fund", future: "Future", coin: "Coin" };
const POS_TONE: Record<Position, PillTone> = { inside: "up", "near the top": "accent", past: "muted", below: "muted" };
const POS_WORDS: Record<Position, string> = { inside: "Inside the zone", "near the top": "Near the top of the zone", past: "Past the zone", below: "Below the zone" };
const PAGE = 24;

const money = (x: number | null | undefined) => {
  if (x == null || !Number.isFinite(x)) return MISSING;
  const d = x >= 1000 ? 0 : x >= 10 ? 2 : x >= 1 ? 2 : 4;
  return `$${x.toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d })}`;
};

export function useBuyingWindows(): WindowsLoad | null | undefined {
  const fetchIt = useServerFn(loadBuyingWindowsView);
  const [load, setLoad] = useState<WindowsLoad | null | undefined>(undefined);
  useEffect(() => {
    let alive = true;
    fetchIt()
      .then((l) => alive && setLoad(l))
      .catch(() => alive && setLoad(null));
    return () => {
      alive = false;
    };
  }, [fetchIt]);
  return load;
}

/** Live prices for the cards on screen, from the shared stream (with the server poll behind it). */
function useCardPrices(cards: readonly Card[]): ReadonlyMap<string, number> {
  const symbols = useMemo(() => cards.filter((c) => c.kind !== "coin").map((c) => c.symbol), [cards]);
  const coins = useMemo(() => cards.filter((c) => c.kind === "coin").map((c) => c.symbol), [cards]);
  const kinds = useMemo(() => Object.fromEntries(cards.map((c) => [c.symbol, LIVE_KIND[c.kind]])), [cards]);
  const live = useLivePrices(symbols, coins, { kinds });
  return useMemo(() => new Map([...live.prices].map(([s, p]) => [s, p.price])), [live.prices]);
}

export function zoneOfLeg(l: Leg): WindowZone {
  return { low: l.zone.low, top: l.zone.top, past: l.zone.past, anchor: l.zone.anchor, label: `Buying window since ${shortDate(l.opened)}` };
}

/** The coloured bar: where the price sits from the zone's low to the point where it has run past. */
function ZoneBar({ price, zone, compact = false }: { price: number | null; zone: Zone; compact?: boolean }) {
  const f = barFraction(price, zone);
  const topAt = (zone.top - zone.low) / (zone.past - zone.low);
  const pos = positionIn(price, zone);
  return (
    <div>
      <div className="relative h-2.5 w-full overflow-hidden rounded-full bg-surface-2" role="img" aria-label={`${pos ? POS_WORDS[pos] : "No price yet"}: zone ${money(zone.low)} to ${money(zone.past)}`}>
        <div className="absolute inset-y-0 left-0 bg-up/35" style={{ width: `${topAt * 100}%` }} />
        <div className="absolute inset-y-0 bg-primary/30" style={{ left: `${topAt * 100}%`, right: 0 }} />
        {f != null && <div className="absolute inset-y-[-2px] w-1 rounded bg-fg" style={{ left: `calc(${f * 100}% - 2px)` }} />}
      </div>
      {!compact && <div className="mt-1 flex justify-between font-mono text-[11px] text-muted">
        <span>{money(zone.low)}</span>
        <span>{money(zone.top)}</span>
        <span>{money(zone.past)}</span>
      </div>}
    </div>
  );
}

/** The mini chart: the last closes with the zone shaded and the anchor dashed. */
function MiniChart({ closes, zone, price, w = 160, h = 48 }: { closes: readonly number[]; zone: Zone; price: number | null; w?: number; h?: number }) {
  const pts = price != null ? [...closes, price] : [...closes];
  if (pts.length < 2) return <span className="text-xs text-muted">{MISSING}</span>;
  const lo = Math.min(...pts, zone.low);
  const hi = Math.max(...pts, zone.past);
  const y = (v: number) => h - 2 - ((v - lo) / (hi - lo || 1)) * (h - 4);
  const x = (i: number) => (i / (pts.length - 1)) * w;
  const d = pts.map((v, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join("");
  return (
    <svg width="100%" viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none" className="h-12 w-full" role="img" aria-label="Daily closes with the window's zone shaded">
      <rect x={0} y={y(zone.past)} width={w} height={Math.max(1, y(zone.low) - y(zone.past))} className="fill-up/15" />
      <line x1={0} x2={w} y1={y(zone.anchor)} y2={y(zone.anchor)} className="stroke-muted" strokeDasharray="3 3" strokeWidth={1} />
      <path d={d} fill="none" strokeWidth={1.5} className="stroke-fg" />
    </svg>
  );
}

function EvidenceLine({ e }: { e: Evidence | undefined }) {
  if (!e) return <p className="text-xs text-muted">{MISSING}</p>;
  return (
    <div className="text-sm">
      <p>
        <span className="font-medium">{e.name}</span>{" "}
        <Pill tone="up" dot title={`Register entry ${e.registerId}, read through the site's test ledger`}>
          {e.verdict}
        </Pill>
      </p>
      <p className="mt-0.5 text-muted">What the past shows: {e.plain}</p>
      {e.caveat && <p className="mt-0.5 text-xs text-muted">{e.caveat}</p>}
    </div>
  );
}

function closesWhen(l: Leg): string[] {
  const def = signalDef(l.signalId);
  const out = [`${shortDate(l.endsOn)}, when ${def?.monthly ? "the month the rule was tested over" : "the test's horizon"} ends`, `a close above ${money(l.zone.past)} (it has run past)`];
  if (def?.closesBelow) out.push(`a close below ${money(l.zone.low)} (the breakout has failed)`);
  if (def?.offGrace != null) out.push(`the signal stops naming it for more than ${def.offGrace} sessions`);
  out.push("its test stops passing on the ledger");
  return out;
}

function WindowCard({ card, today, price, evidence, onOpen }: { card: Card; today: string; price: number | null; evidence: Record<string, Evidence>; onOpen?: OpenWindow }) {
  const head = card.legs[0];
  const pos = positionIn(price ?? head.last, head.zone);
  const left = sessionsBetween(today, head.endsOn);
  const open = () => onOpen?.(card.symbol, card.name, WATCH_KIND[card.kind], zoneOfLeg(head));
  return (
    <Panel>
      <div className="flex items-start gap-2 px-4 pt-3 sm:px-5">
        <WatchStar symbol={card.symbol} name={card.name} kind={WATCH_KIND[card.kind]} />
        <div className="min-w-0 flex-1">
          <button type="button" onClick={open} className="text-left hover:text-primary">
            <span className="font-mono text-base font-semibold">{card.symbol}</span>
            {card.name && <span className="ml-2 text-sm text-muted">{card.name}</span>}
          </button>
          <p className="text-xs text-muted">
            {KIND_WORDS[card.kind]}
            {card.sector && card.kind === "stock" ? ` · ${card.sector}` : ""} · window open since {shortDate(head.opened)} · {timeLeftWords(today, head.endsOn)}
            {head.conditionSince && head.conditionSince < head.opened ? ` · condition held since ${shortDate(head.conditionSince)}` : ""}
          </p>
        </div>
        <div className="shrink-0 text-right">
          <p className="font-mono text-base">{money(price ?? head.last)}</p>
          <p className="text-[11px] text-muted">{price != null ? "live" : `close ${shortDate(head.lastDay)}`}</p>
        </div>
      </div>
      <div className="space-y-3 px-4 py-3 sm:px-5">
        <div>
          <div className="mb-1 flex flex-wrap items-center gap-2 text-xs">
            {pos && <Pill tone={POS_TONE[pos]} dot>{POS_WORDS[pos]}</Pill>}
            <span className="text-muted">
              Under {money(head.zone.top)} is inside the window; above {money(head.zone.past)} it has run past.
            </span>
          </div>
          <ZoneBar price={price ?? head.last} zone={head.zone} />
        </div>
        <button type="button" onClick={open} className="block w-full rounded-lg border border-border bg-bg px-2 py-1 text-left hover:border-primary" aria-label={`Open ${card.symbol}'s chart with the zone`}>
          <MiniChart closes={head.spark} zone={head.zone} price={price} />
          <span className="block text-[11px] text-muted">Last {head.spark.length} daily closes{price != null ? " and the live price" : ""}; shaded: the zone; dashed: the close it opened at ({money(head.zone.anchor)}).</span>
        </button>
        <div className="space-y-2">
          {card.legs.slice(0, 3).map((l) => (
            <div key={l.key}>
              <EvidenceLine e={evidence[l.signalId]} />
              {l !== head && <p className="text-xs text-muted">This window: open since {shortDate(l.opened)} · {timeLeftWords(today, l.endsOn)}</p>}
            </div>
          ))}
          {card.legs.length > 1 && <p className="text-xs text-muted">No registered test covered these signals together, so they are listed side by side with no combined score.</p>}
        </div>
        {card.kind === "stock" && left > 0 && <EarningsWindowChip symbol={card.symbol} sessions={left} />}
        {card.kind === "stock" && <CongressChip symbol={card.symbol} />}
        <Fold summary="What would close it" className="-mx-4 sm:-mx-5">
          <ul className="list-disc space-y-0.5 pl-5 text-muted">
            {closesWhen(head).map((x) => (
              <li key={x}>{x}</li>
            ))}
          </ul>
          <p className="mt-2 text-xs text-muted">The zone is a description, not a tested level: the close the window opened at, plus or minus two typical daily moves ({pctWords(head.zone.move, 1)} a day over the 20 sessions before). The test bought at the close after the signal; the later in the window, the less a buy resembles what was tested.</p>
        </Fold>
      </div>
    </Panel>
  );
}

function Chips<T extends string>({ value, options, onChange, label }: { value: T; options: Array<[T, string]>; onChange: (v: T) => void; label: string }) {
  return (
    <div role="group" aria-label={label} className="flex flex-wrap gap-1.5">
      {options.map(([v, words]) => (
        <button key={v} type="button" aria-pressed={value === v} onClick={() => onChange(v)} className={`min-h-11 rounded-full border px-3 text-sm sm:min-h-9 ${value === v ? "border-primary bg-primary/10 font-medium text-primary" : "border-border text-muted hover:text-fg"}`}>
          {words}
        </button>
      ))}
    </div>
  );
}

function Toggle({ on, onChange, children }: { on: boolean; onChange: (v: boolean) => void; children: string }) {
  return (
    <button type="button" aria-pressed={on} onClick={() => onChange(!on)} className={`min-h-11 rounded-full border px-3 text-sm sm:min-h-9 ${on ? "border-primary bg-primary/10 font-medium text-primary" : "border-border text-muted hover:text-fg"}`}>
      {children}
    </button>
  );
}

function WeekStrip({ cards, today }: { cards: readonly Card[]; today: string }) {
  const weeks = weekStrip(cards, today);
  if (!weeks.length) return null;
  const max = Math.max(...weeks.map((w) => w.open), 1);
  const thisWeek = weekOf(today);
  return (
    <div className="overflow-x-auto">
      <ol className="flex min-w-max gap-1.5" aria-label="Windows by week">
        {weeks.map((w) => (
          <li key={w.week} className={`w-20 shrink-0 rounded-lg border px-2 py-1.5 text-xs ${w.week === thisWeek ? "border-primary" : "border-border"}`}>
            <p className="font-medium">{w.week === thisWeek ? "This week" : `Wk of ${shortDate(w.week)}`}</p>
            <div className="mt-1 h-1.5 rounded-full bg-surface-2">
              <div className="h-1.5 rounded-full bg-up/60" style={{ width: `${(w.open / max) * 100}%` }} />
            </div>
            <p className="mt-1 text-muted">{w.open} open</p>
            <p className="text-muted">{w.opened ? `${w.opened} opened` : "–"}{w.ending ? ` · ${w.ending} end` : ""}</p>
          </li>
        ))}
      </ol>
    </div>
  );
}

function TallyLine({ store }: { store: WindowsStore }) {
  const t = store.tally;
  return (
    <p className="text-sm">
      <span className="font-medium">Forward record of every window this page opens</span> ({store.forwardId}): {t.written.toLocaleString("en-US")} written · {t.graded.toLocaleString("en-US")} graded ·{" "}
      {t.graded === 0 ? (
        "filling in: the first windows settle at the end of their horizon."
      ) : (
        <>
          {t.status === "too few to tell" ? "too few to tell yet" : t.status} · beat SPY in {shareWords(t.beatSpy)} · average against SPY {pctWords(t.meanVsSpy, 2)}
          {t.tVsSpy != null ? ` (t ${t.tVsSpy.toFixed(1)} over ${t.sessions} opening sessions)` : ""} · against each stock's own base rate {pctWords(t.meanVsBase, 2)}
        </>
      )}
    </p>
  );
}

function WhyEmpty({ store }: { store: WindowsStore | null }) {
  const off = store?.signals.filter((s) => !s.on) ?? [];
  const on = store?.signals.filter((s) => s.on) ?? [];
  return (
    <Panel>
      <PanelHeader title="Why nothing is here" />
      <div className="space-y-2 px-4 py-3 text-sm sm:px-5">
        {!store ? (
          <p className="text-muted">The collector has not worked the windows out yet. They are re-worked after each close and whenever Today's board changes.</p>
        ) : (
          <>
            <p className="text-muted">A window opens only when a signal whose registered test passed names something. Right now none of them does{on.length ? " that matches these filters" : ""}.</p>
            {on.length > 0 && <p className="text-muted">Signals that may open a window: {on.map((s) => `${s.name} (${s.named} named on the board)`).join("; ")}.</p>}
            {off.length > 0 && (
              <ul className="list-disc space-y-0.5 pl-5 text-muted">
                {off.map((s) => (
                  <li key={s.id}>
                    {s.name}: {s.why}
                  </li>
                ))}
              </ul>
            )}
          </>
        )}
      </div>
    </Panel>
  );
}

export function BuyingWindowsTab({ onOpen }: { onOpen?: OpenWindow }) {
  const load = useBuyingWindows();
  const store = load?.store ?? null;
  const [f, setF] = useState<Filters>(NO_FILTERS);
  const [shown, setShown] = useState(PAGE);
  const today = store?.day ?? new Date().toISOString().slice(0, 10);
  const all = useMemo(() => (store ? cardsOf(store.legs, store.evidence) : []), [store]);
  const prices = useCardPrices(all.slice(0, 120));
  const cards = useMemo(() => all.filter((c) => passesFilters(c, f, today, prices.get(c.symbol) ?? null)), [all, f, today, prices]);
  const sectors = useMemo(() => [...new Set(all.map((c) => c.sector ?? "Other"))].sort(), [all]);
  const closed = useMemo(() => (store?.legs ?? []).filter((l) => l.closedOn).sort((a, b) => (b.closedOn ?? "").localeCompare(a.closedOn ?? "")), [store]);
  const set = <K extends keyof Filters>(k: K, v: Filters[K]) => {
    setF((x) => ({ ...x, [k]: v }));
    setShown(PAGE);
  };

  return (
    <div className="space-y-4">
      <Panel tone="accent">
        <PanelHeader eyebrow="Markets" title="Buying windows" tone="accent" as="h1">
          <span className="font-medium text-fg">Not advice.</span> A window is a stretch of time, not a moment: it opens when a signal that passed a registered test names something, and stays open for as long as that test held its cases, unless the price runs past the zone first. Past results do not promise future ones. No orders, no sizes.
        </PanelHeader>
        <div className="space-y-2 px-4 py-3 sm:px-5">
          {load === undefined ? (
            <p className="text-sm text-muted">Loading…</p>
          ) : !store ? (
            <p className="text-sm text-muted">{load?.unavailable ?? "No windows are stored yet."}</p>
          ) : (
            <>
              <p className="text-sm">
                <span className="font-semibold">{all.length}</span> instrument{all.length === 1 ? "" : "s"} with an open window, as of the close on {shortDate(store.day)}. Sorted by tested evidence: signals whose test showed a higher <em>average</em> return come first; then signals whose test showed only a higher <em>chance of a sharp rise</em>; within each, by how clearly the test passed.
              </p>
              <TallyLine store={store} />
            </>
          )}
        </div>
      </Panel>

      {store && all.length > 0 && (
        <Panel>
          <div className="space-y-2 px-4 py-3 sm:px-5">
            <Chips label="Kind" value={f.kind} onChange={(v) => set("kind", v)} options={[["all", "All"], ["stock", "Stocks"], ["fund", "Funds"], ["future", "Futures"], ["coin", "Coins"]]} />
            <div className="flex flex-wrap items-center gap-1.5">
              <Chips label="Horizon" value={f.horizon} onChange={(v) => set("horizon", v)} options={[["all", "Any horizon"], ["days", "Days"], ["weeks", "Weeks"], ["months", "Months"]]} />
              <Toggle on={f.under10} onChange={(v) => set("under10", v)}>Under $10</Toggle>
              <Toggle on={f.justOpened} onChange={(v) => set("justOpened", v)}>Just opened</Toggle>
              <Toggle on={f.closingSoon} onChange={(v) => set("closingSoon", v)}>Closing soon</Toggle>
              <label className="flex min-h-11 items-center gap-1.5 text-sm text-muted sm:min-h-9">
                Sector
                <select value={f.sector} onChange={(e) => set("sector", e.target.value)} className="rounded-md border border-border bg-bg px-2 py-1 text-sm text-fg">
                  <option value="all">All</option>
                  {sectors.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <WeekStrip cards={cards} today={today} />
          </div>
        </Panel>
      )}

      {store && cards.length > 0 ? (
        <>
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            {cards.slice(0, shown).map((c) => (
              <WindowCard key={c.symbol} card={c} today={today} price={prices.get(c.symbol) ?? null} evidence={store.evidence} onOpen={onOpen} />
            ))}
          </div>
          {cards.length > shown && (
            <button type="button" onClick={() => setShown((n) => n + PAGE)} className="min-h-11 w-full rounded-xl border border-border text-sm text-muted hover:text-fg">
              Show {Math.min(PAGE, cards.length - shown)} more of {cards.length - shown}
            </button>
          )}
        </>
      ) : load !== undefined ? (
        <WhyEmpty store={store} />
      ) : null}

      {store && (
        <Panel>
          <Fold summary="Every signal and its test" hint="what may rank, and what is context only">
            <table className="w-full text-left text-xs">
              <thead className="text-muted">
                <tr>
                  <th className="py-1 pr-2 font-medium">Signal</th>
                  <th className="py-1 pr-2 font-medium">Horizon</th>
                  <th className="py-1 pr-2 font-medium">Verdict</th>
                  <th className="py-1 font-medium">Opens windows</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {store.signals.map((s) => {
                  const e = store.evidence[s.id];
                  return (
                    <tr key={s.id} className="align-top">
                      <td className="py-1.5 pr-2">{s.name}</td>
                      <td className="py-1.5 pr-2 text-muted">{e?.horizonWords ?? MISSING}</td>
                      <td className="py-1.5 pr-2">{e ? `${e.verdict}${e.strength != null ? ` (weaker half t ${e.strength.toFixed(1)}, ${e.cases?.toLocaleString("en-US") ?? MISSING} cases)` : ""}` : MISSING}</td>
                      <td className="py-1.5 text-muted">{s.on ? "Yes" : `No: ${s.why}`}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            <p className="mt-3 font-medium">Shown as context only, never used to open or rank a window</p>
            <ul className="mt-1 space-y-1.5">
              {store.context.map((c) => (
                <li key={c.registerId}>
                  <span className="font-medium">{c.name}</span> <span className="text-muted">({c.registerId}: {c.verdict})</span>
                  <span className="block text-muted">{c.why} {c.line}</span>
                </li>
              ))}
            </ul>
          </Fold>
          <Fold summary="How windows are made">
            <ul className="list-disc space-y-1 pl-5 text-muted">
              <li>A window opens on the session a passed-test signal on Today's board names an instrument (the board keeps the first 40 of each signal's list). Its test's verdict is read through the site's test ledger every time, never typed in; a signal whose test failed, is untested or is still running can never open or rank one.</li>
              <li>It stays open for the test's own horizon (20 sessions, 60 for the breakout rules, to the end of the next month for the monthly rules) and closes early when a close runs past the zone, falls below it (breakouts only), the signal stops naming it, or its test stops passing.</li>
              <li>Sorting is not a forecast of size: first by what the test measured (a higher average return, then only a higher chance of a sharp rise), then by the weaker half's t-statistic of its own test.</li>
              <li>Earnings inside a window are flagged on the card (untested), because prices swing wider in report weeks; none of these signals' tests left report weeks out, so a report does not close a window.</li>
              <li>Every window this page opens is written to register {store.forwardId} when it opens and graded at its scheduled end against SPY over the same sessions; it is judged at 200 graded windows over 40 opening sessions.</li>
            </ul>
            {store.notes.length > 0 && <p className="mt-2 text-xs text-muted">Last run: {store.notes.join("; ")}.</p>}
          </Fold>
          {closed.length > 0 && (
            <Fold summary={`Just closed (${closed.length})`}>
              <ul className="space-y-1">
                {closed.slice(0, 40).map((l) => (
                  <li key={l.key} className="text-muted">
                    <span className="font-mono text-fg">{l.symbol}</span> · {signalDef(l.signalId)?.name ?? l.signalId} · opened {shortDate(l.opened)}, closed {shortDate(l.closedOn)}: {l.closedWhy ? CLOSE_WORDS[l.closedWhy] : MISSING}
                  </li>
                ))}
              </ul>
            </Fold>
          )}
        </Panel>
      )}
    </div>
  );
}

/** The Today block: the first few open windows, compact, with a link to the tab. */
export function BuyingWindowsToday({ onGo, onOpen }: { onGo: () => void; onOpen?: OpenWindow }) {
  const load = useBuyingWindows();
  const store = load?.store ?? null;
  const all = useMemo(() => (store ? cardsOf(store.legs, store.evidence) : []), [store]);
  const top = all.slice(0, 5);
  const prices = useCardPrices(top);
  if (load === undefined) return null;
  const today = store?.day ?? "";
  return (
    <Panel>
      <PanelHeader eyebrow="Tested signals only · not advice" title="Open buying windows" aside={<span className="text-sm text-muted">{store ? `${all.length} open` : MISSING}</span>}>
        Windows opened by signals that passed a registered test. Past results do not promise future ones.
      </PanelHeader>
      {top.length ? (
        <ul className="divide-y divide-border">
          {top.map((c) => {
            const head = c.legs[0];
            const price = prices.get(c.symbol) ?? null;
            const pos = positionIn(price ?? head.last, head.zone);
            return (
              <li key={c.symbol} className="px-4 py-2 sm:px-5">
                <button type="button" onClick={() => onOpen?.(c.symbol, c.name, WATCH_KIND[c.kind], zoneOfLeg(head))} className="flex min-h-11 w-full items-center gap-3 text-left">
                  <span className="min-w-0 flex-1">
                    <span className="font-mono text-sm font-semibold">{c.symbol}</span>
                    <span className="ml-2 text-xs text-muted">{store?.evidence[head.signalId]?.name ?? MISSING}</span>
                    <span className="block text-xs text-muted">Open since {shortDate(head.opened)} · {timeLeftWords(today, head.endsOn)}</span>
                  </span>
                  <span className="w-24 shrink-0">
                    <ZoneBar price={price ?? head.last} zone={head.zone} compact />
                  </span>
                  <span className="w-20 shrink-0 text-right">
                    <span className="block font-mono text-sm">{money(price ?? head.last)}</span>
                    {pos && <span className="text-[11px] text-muted">{POS_WORDS[pos].replace(" of the zone", "")}</span>}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="px-4 py-3 text-sm text-muted sm:px-5">{store ? "No tested signal has an open window right now." : (load?.unavailable ?? "Not worked out yet.")}</p>
      )}
      <PanelLink onClick={onGo}>All buying windows</PanelLink>
    </Panel>
  );
}
