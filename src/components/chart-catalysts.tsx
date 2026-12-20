// The "Catalysts" filter for any chart of one asset over time (owner 2026-12-09): the chip group, the flags, the
// hover/tap card and the "Catalysts in this window" table. One read of the stored events per asset
// (chart-catalysts.functions.ts); switching chips or windows redraws from that answer and asks nothing again.
// Markers are labelled context ("what happened when"), never a signal, and no typical move per event type is shown.
import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { useServerFn } from "@tanstack/react-start";
import { Fold } from "@/components/ui/fold";
import { CsvButton } from "@/components/ui/csv-button";
import { loadChartCatalystsFn } from "@/lib/chart-catalysts.functions";
import { withParam } from "@/lib/url-state";
import {
  CATALYST_ONLY_PARAM,
  CATALYST_PARAM,
  CSV_HEADER,
  CSV_HEADER_POINTS,
  GROUPS,
  TONE_VAR,
  bigMoveDays,
  catalystStoreKey,
  chipStates,
  csvRows,
  defaultGroups,
  groupsFor,
  initialSelection,
  mergeEvents,
  moveText,
  moveTone,
  selectionText,
  sortRows,
  stackRows,
  stackTone,
  withMoves,
  type CatalystAsset,
  type CatalystBar,
  type CatalystGroup,
  type ChartCatalystsLoad,
  type ChartEvent,
  type EventRow,
  type EventStack,
  type GroupStatus,
  type MoveUnit,
  type SortKey,
} from "@/lib/chart-catalysts";

const DAY_MS = 86_400_000;
const TONE_CLASS = { up: "text-up", down: "text-down", flat: "text-muted", none: "text-muted" } as const;
const KEEP_MS = 10 * 60_000;
const reads = new Map<string, { at: number; promise: Promise<ChartCatalystsLoad> }>();
const isoDay = (ms: number) => new Date(ms).toISOString().slice(0, 10);
const longDay = (date: string) => new Date(`${date}T12:00:00Z`).toLocaleDateString("en-US", { timeZone: "UTC", weekday: "short", year: "numeric", month: "short", day: "numeric" });

export type CatalystFilter = {
  kind: CatalystAsset;
  symbol: string;
  states: GroupStatus[];
  selected: ReadonlySet<CatalystGroup>;
  toggle: (g: CatalystGroup) => void;
  setAll: () => void;
  setNone: () => void;
  /** "Show only days with a catalyst": the price line is dimmed elsewhere. */
  only: boolean;
  setOnly: (on: boolean) => void;
  /** Every event with its two moves, whichever chips are on. */
  rows: EventRow[];
  /** The rows of the switched-on chips. */
  shown: EventRow[];
  load: ChartCatalystsLoad | null;
  loading: boolean;
  /** Percent moves for a price; points of chance for a bet. */
  unit: MoveUnit;
};

/** The viewer's chips for an asset type: the address first, then this browser's stored choice, then the default. Written back to both. */
function useSelection(kind: CatalystAsset): { selected: CatalystGroup[]; only: boolean; write: (next: CatalystGroup[]) => void; writeOnly: (on: boolean) => void } {
  const [selected, setSelected] = useState<CatalystGroup[]>(() => defaultGroups(kind));
  const [only, setOnly] = useState(false);
  useEffect(() => {
    let stored: string | null = null;
    let storedOnly: string | null = null;
    try {
      stored = window.localStorage.getItem(catalystStoreKey(kind));
      storedOnly = window.localStorage.getItem(`${catalystStoreKey(kind)}:only`);
    } catch { /* storage off */ }
    const q = new URLSearchParams(window.location.search);
    setSelected(initialSelection(q.get(CATALYST_PARAM), stored, kind));
    setOnly((q.get(CATALYST_ONLY_PARAM) ?? storedOnly) === "1");
  }, [kind]);
  const address = (name: string, value: string, fallback: string) => {
    try {
      const q = withParam(window.location.search, name, value, fallback);
      window.history.replaceState(window.history.state, "", `${window.location.pathname}${q}${window.location.hash}`);
    } catch { /* the address stays as it was */ }
  };
  const write = (next: CatalystGroup[]) => {
    const text = selectionText(next, kind);
    setSelected(groupsFor(kind).filter((g) => next.includes(g)));
    try {
      window.localStorage.setItem(catalystStoreKey(kind), text);
    } catch { /* storage off */ }
    address(CATALYST_PARAM, text, selectionText(defaultGroups(kind), kind));
  };
  const writeOnly = (on: boolean) => {
    setOnly(on);
    try {
      window.localStorage.setItem(`${catalystStoreKey(kind)}:only`, on ? "1" : "0");
    } catch { /* storage off */ }
    address(CATALYST_ONLY_PARAM, on ? "1" : "", "");
  };
  return { selected, only, write, writeOnly };
}

/**
 * Everything a chart needs for its catalysts filter. `bars` are the daily bars the chart already holds (the moves and
 * the big-move days are read from them); `extra` are events the page already has in hand (the loaded price series'
 * splits and dividends, the page's catalyst list), merged with the stored read by id. Pass `symbol` "" to switch the
 * stored read off.
 */
export function useCatalystFilter({ kind, symbol, bars, extra }: { kind: CatalystAsset; symbol: string; bars: readonly CatalystBar[]; extra?: readonly ChartEvent[] }): CatalystFilter {
  const ask = useServerFn(loadChartCatalystsFn);
  const [load, setLoad] = useState<ChartCatalystsLoad | null>(null);
  const [loading, setLoading] = useState(false);
  useEffect(() => {
    let alive = true;
    setLoad(null);
    if (!symbol) return;
    const key = `${kind}:${symbol}`;
    const now = Date.now();
    let hit = reads.get(key);
    if (!hit || now - hit.at > KEEP_MS) {
      hit = { at: now, promise: ask({ data: { symbol, kind, from: isoDay(now - 3660 * DAY_MS), to: isoDay(now + 370 * DAY_MS) } }) };
      reads.set(key, hit);
      if (reads.size > 40) reads.delete(reads.keys().next().value as string);
    }
    setLoading(true);
    hit.promise
      .then((l) => alive && setLoad(l))
      .catch(() => {
        reads.delete(key);
        if (alive) setLoad({ symbol, kind, from: "", to: "", day: "", asOf: "", events: [], groups: [], outsideRefused: 0, unavailable: "the read did not answer" });
      })
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
  }, [ask, kind, symbol]);

  const sel = useSelection(kind);
  const unit: MoveUnit = kind === "bet" ? "points" : "ratio";
  const events = useMemo(() => mergeEvents(extra ?? [], load?.events ?? [], kind === "bet" ? [] : bigMoveDays(bars, symbol)).filter((e) => groupsFor(kind).includes(e.group)), [extra, load, bars, symbol, kind]);
  const rows = useMemo(() => withMoves(events, bars, unit), [events, bars, unit]);
  const states = useMemo(() => chipStates(kind, load?.groups ?? null, events, loading || (!!symbol && !load), load?.unavailable ?? null), [kind, load, events, loading, symbol]);
  const selected = useMemo(() => new Set(sel.selected), [sel.selected]);
  const shown = useMemo(() => rows.filter((r) => selected.has(r.group)), [rows, selected]);
  const live = states.filter((s) => s.count > 0).map((s) => s.group);
  return {
    kind,
    symbol,
    states,
    selected,
    toggle: (g) => sel.write(selected.has(g) ? sel.selected.filter((x) => x !== g) : [...sel.selected, g]),
    // "All" switches on every chip that has events; a disabled chip has nothing to draw.
    setAll: () => sel.write(live.length ? live : groupsFor(kind)),
    setNone: () => sel.write([]),
    only: sel.only,
    setOnly: sel.writeOnly,
    rows,
    shown,
    load,
    loading,
    unit,
  };
}

const chipClass = (on: boolean, off = false) => `min-h-11 rounded-md border px-2 py-1 text-left font-mono text-xs sm:min-h-0 ${off ? "cursor-help border-dashed border-border text-muted opacity-60" : on ? "border-primary text-fg" : "border-border text-muted"}`;

/**
 * The fourth chip group beside Averages / Bands / Levels. A chip with no stored event for this asset is drawn
 * disabled; hovering or tapping it says why. `inWindow` is the count on screen, for the fold's hint.
 */
export function CatalystChips({ filter, inWindow, note, className = "" }: { filter: CatalystFilter; inWindow?: number; note?: ReactNode; className?: string }) {
  const [why, setWhy] = useState<{ group: CatalystGroup; text: string } | null>(null);
  // Closed until the reader opens it (the chart comes first; owner 2026-12-12), and it remembers their choice.
  const [open, setOpen] = useState(false);
  const key = "pulse-desk-chart-catalysts:open";
  useEffect(() => {
    try {
      setOpen(window.localStorage.getItem(key) === "1");
    } catch { /* storage off */ }
  }, []);
  const on = filter.states.filter((s) => s.count > 0 && filter.selected.has(s.group)).length;
  const live = filter.states.filter((s) => s.count > 0).length;
  return (
    <Fold
      summary="Catalysts"
      hint={`${inWindow != null ? (inWindow === 0 ? "none inside this span (a longer span shows more) · " : `${inWindow} shown · `) : ""}${on} of ${live} layers on${filter.states.length > live ? ` · ${filter.states.length - live} with nothing stored` : ""}`}
      className={className}
      inset
      open={open}
      onToggle={(next) => {
        setOpen(next);
        try {
          window.localStorage.setItem(key, next ? "1" : "0");
        } catch { /* storage off */ }
      }}
    >
      <div className="flex flex-wrap gap-2" role="group" aria-label="Catalyst layers">
        <button type="button" onClick={filter.setAll} className={chipClass(false)} aria-label="Switch every catalyst layer on">All</button>
        <button type="button" onClick={filter.setNone} className={chipClass(false)} aria-label="Switch every catalyst layer off">None</button>
        {filter.states.map((s) => {
          const spec = GROUPS[s.group];
          const off = s.count === 0;
          const active = !off && filter.selected.has(s.group);
          return (
            <button
              key={s.group}
              type="button"
              aria-pressed={off ? undefined : active}
              aria-disabled={off || undefined}
              title={off ? (s.reason ?? "Nothing stored for this asset.") : `${spec.hint}.${s.covers ? ` Stored record: ${s.covers}.` : ""}`}
              onClick={() => (off ? setWhy(why?.group === s.group ? null : { group: s.group, text: s.reason ?? "Nothing stored for this asset." }) : filter.toggle(s.group))}
              className={chipClass(active, off)}
            >
              <span className="mr-1 inline-block h-2 w-2 rounded-full align-middle" style={{ background: off ? "var(--color-border-strong)" : TONE_VAR[spec.tone] }} aria-hidden="true" />
              {spec.label}
              <span className="text-muted"> {off ? "— none stored" : `· ${s.count}`}</span>
            </button>
          );
        })}
        <button type="button" onClick={() => filter.setOnly(!filter.only)} aria-pressed={filter.only} className={chipClass(filter.only)} title="Dims the price line except on days that carry a switched-on catalyst">
          Show only days with a catalyst
        </button>
      </div>
      {why && (
        <p className="mt-2 text-xs text-muted" role="status">
          <span className="text-fg">{GROUPS[why.group].label}:</span> {why.text}
        </p>
      )}
      <p className="mt-2 text-xs text-muted">
        Flags mark what happened when, from what the site already has stored: context, not a signal. No typical move per event type is shown until a registered study of them exists.
        {filter.load?.asOf ? ` Stored events read ${new Date(filter.load.asOf).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" })}.` : ""}
        {note ? <> {note}</> : null}
      </p>
    </Fold>
  );
}

/**
 * The flags, drawn inside a chart's own SVG: a faint vertical line per stack, a small flag on the date axis (the
 * group's letter, or the count when several share a place) and, for a past event, a ring on the price line.
 * `yOf` gives the price line's height at a stack (null when unknown).
 */
export function CatalystMarks({ stacks, top, height, yOf, active, onHover, onPin }: { stacks: readonly EventStack[]; top: number; height: number; yOf?: (s: EventStack) => number | null; active?: number | null; onHover: (s: EventStack | null) => void; onPin: (s: EventStack) => void }) {
  const base = top + height;
  return (
    <g>
      {stacks.map((s) => {
        const tone = stackTone(s);
        const color = TONE_VAR[tone];
        const one = s.rows.length === 1 || s.rows.every((r) => r.group === s.rows[0].group);
        const text = s.rows.length > 1 ? String(s.rows.length) : GROUPS[s.rows[0].group].glyph;
        const y = !s.future && yOf ? yOf(s) : null;
        const on = active === s.t;
        const words = `${s.rows.length} catalyst${s.rows.length === 1 ? "" : "s"} on ${longDay(s.rows[0].date)}: ${s.rows.slice(0, 3).map((r) => r.title).join("; ")}`;
        const key = (e: KeyboardEvent<SVGGElement>) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            onPin(s);
          }
        };
        return (
          <g key={`${s.t}${s.future ? "f" : ""}`} role="button" tabIndex={0} aria-label={words} className="cursor-pointer outline-none" onMouseEnter={() => onHover(s)} onMouseLeave={() => onHover(null)} onFocus={() => onHover(s)} onBlur={() => onHover(null)} onClick={() => onPin(s)} onKeyDown={key}>
            <line x1={s.x} x2={s.x} y1={top + 2} y2={base - 13} stroke={color} strokeWidth={on ? 1.5 : 1} strokeOpacity={on ? 0.9 : 0.18} strokeDasharray={s.future ? "3 3" : undefined} />
            {y != null && Number.isFinite(y) && <circle cx={s.x} cy={y} r={on ? 4 : 3} fill="var(--color-bg)" stroke={color} strokeWidth={1.5} />}
            <rect x={s.x - 7} y={base - 13} width={14} height={12} rx={2} fill={color} stroke={on ? "var(--color-fg)" : "none"} strokeWidth={1} opacity={one ? 1 : 0.9} />
            <text x={s.x} y={base - 4} textAnchor="middle" fontSize={text.length > 1 ? 7.5 : 9} fontWeight={700} fill="var(--color-bg)" style={{ pointerEvents: "none" }}>{text}</text>
            {/* A wider, invisible target so the flag is easy to hit with a finger. */}
            <rect x={s.x - 11} y={base - 26} width={22} height={26} fill="transparent" />
            <rect x={s.x - 4} y={top} width={8} height={Math.max(0, height - 26)} fill="transparent" />
          </g>
        );
      })}
    </g>
  );
}

/** The card for one flag: what happened, the source and time, the move that session and over the next five, and a link. Hover shows it; a click or tap pins it. */
export function CatalystCard({ stack, left, width, pinned, onClose, unit = "ratio" }: { stack: EventStack; left: number; width: number; pinned: boolean; onClose: () => void; unit?: MoveUnit }) {
  const cardWidth = Math.min(300, Math.max(200, width - 8));
  const x = Math.max(4, Math.min(left - cardWidth / 2, width - cardWidth - 4));
  const list = stack.rows.slice(0, 4);
  return (
    <div role={pinned ? "dialog" : "tooltip"} aria-label="Catalyst details" className={`absolute top-5 z-20 max-h-64 overflow-y-auto rounded-lg border bg-surface px-2.5 py-2 text-[11px] shadow ${pinned ? "pointer-events-auto border-primary" : "pointer-events-none border-border-strong"}`} style={{ left: x, width: cardWidth }}>
      <div className="mb-1 flex items-baseline justify-between gap-2">
        <span className="font-medium text-fg">{stack.rows.length > 1 ? `${stack.rows.length} events` : GROUPS[stack.rows[0].group].label}{stack.future ? " · ahead" : ""}</span>
        {pinned ? (
          <button type="button" onClick={onClose} className="-my-1 min-h-8 px-1 text-muted hover:text-fg" aria-label="Close the catalyst details">Close ✕</button>
        ) : (
          <span className="text-muted">click to pin</span>
        )}
      </div>
      {list.map((r) => (
        <div key={r.id} className="border-t border-border py-1.5 first:border-t-0 first:pt-0">
          <div className="text-muted">
            <span className="mr-1 inline-block h-2 w-2 rounded-full align-middle" style={{ background: TONE_VAR[r.own ? GROUPS[r.group].tone : "muted"] }} aria-hidden="true" />
            {longDay(r.date)}{r.time ? `, ${r.time}` : ""} · {GROUPS[r.group].label}{r.own ? "" : " · market-wide"}
          </div>
          <div className="text-fg">{r.title}</div>
          {r.detail && <div className="text-muted">{r.detail}</div>}
          {r.future ? (
            <div className="text-muted">Ahead: it has not happened yet, so there is no move to show.</div>
          ) : (
            <dl className="mt-0.5 grid grid-cols-[auto_1fr] gap-x-2 font-mono">
              <dt className="text-muted">Move that session{r.session && r.session !== r.date ? ` (${r.session})` : ""}</dt>
              <dd className={`text-right ${TONE_CLASS[moveTone(r.dayMove)]}`}>{moveText(r.dayMove, unit)}</dd>
              <dt className="text-muted">Next 5 sessions</dt>
              <dd className={`text-right ${TONE_CLASS[moveTone(r.next5)]}`}>{moveText(r.next5, unit)}</dd>
            </dl>
          )}
          <div className="text-muted">
            Source: {r.source}
            {r.url && pinned ? <> · <a className="underline" href={r.url} target="_blank" rel="noreferrer">open</a></> : r.url ? " · pin to open the link" : ""}
          </div>
        </div>
      ))}
      {stack.rows.length > list.length && <div className="border-t border-border pt-1 text-muted">+{stack.rows.length - list.length} more: see the table under the chart.</div>}
      <div className="mt-1 border-t border-border pt-1 text-muted">What happened when: context, not a signal.</div>
    </div>
  );
}

const HEAD: Array<{ key: SortKey | null; label: string; right?: boolean }> = [{ key: "date", label: "Date" }, { key: null, label: "What happened" }, { key: "dayMove", label: "Move that session", right: true }, { key: "next5", label: "Next 5 sessions", right: true }];

/** "Catalysts in this window": the visible events, sortable by date or by either move, with the CSV button. */
export function CatalystTable({ rows, symbol, windowWords, className = "", unit = "ratio" }: { rows: readonly EventRow[]; symbol: string; windowWords?: string; className?: string; unit?: MoveUnit }) {
  const [sort, setSort] = useState<{ key: SortKey; dir: "asc" | "desc" }>({ key: "date", dir: "desc" });
  const sorted = useMemo(() => sortRows(rows, sort.key, sort.dir), [rows, sort]);
  const moveCell = (x: number | null, future: boolean) => <td className={`whitespace-nowrap px-2 py-1 text-right font-mono tabular-nums ${future ? "text-muted" : TONE_CLASS[moveTone(x)]}`}>{future ? "ahead" : moveText(x, unit)}</td>;
  return (
    <Fold lazy summary="Catalysts in this window" hint={`${rows.length} event${rows.length === 1 ? "" : "s"}${windowWords ? ` · ${windowWords}` : ""}`} className={className} inset>
      {rows.length === 0 ? (
        <p className="text-xs text-muted">No switched-on catalyst falls inside this window. Switch more chips on, or choose a longer window.</p>
      ) : (
        <>
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs text-muted">The events drawn on the chart, as a list. Sort by a column's heading.</p>
            <CsvButton name={`${symbol.replace(/[^A-Za-z0-9._-]+/g, "-")}-catalysts`} header={unit === "points" ? CSV_HEADER_POINTS : CSV_HEADER} rows={csvRows(sorted)} />
          </div>
          <div className="max-h-80 overflow-auto rounded-md border border-border">
            <table className="w-full min-w-[30rem] border-collapse text-xs">
              <thead className="sticky top-0 z-10 bg-surface-2 text-left text-muted">
                <tr>
                  {HEAD.map((h) => (
                    <th key={h.label} scope="col" className={`px-2 py-1.5 font-medium ${h.right ? "text-right" : ""}`} aria-sort={h.key && sort.key === h.key ? (sort.dir === "asc" ? "ascending" : "descending") : undefined}>
                      {h.key ? (
                        <button type="button" className="min-h-8 hover:text-fg" onClick={() => setSort((cur) => ({ key: h.key as SortKey, dir: cur.key === h.key && cur.dir === "desc" ? "asc" : "desc" }))}>
                          {h.label}{sort.key === h.key ? (sort.dir === "asc" ? " ↑" : " ↓") : ""}
                        </button>
                      ) : h.label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {sorted.map((r) => (
                  <tr key={r.id} className="border-t border-border align-top">
                    <td className="whitespace-nowrap px-2 py-1 font-mono tabular-nums text-muted">{r.date}{r.time ? <span className="block text-[10px]">{r.time}</span> : null}</td>
                    <td className="px-2 py-1">
                      <span className="mr-1 inline-block h-2 w-2 rounded-full align-middle" style={{ background: TONE_VAR[r.own ? GROUPS[r.group].tone : "muted"] }} aria-hidden="true" />
                      <span className="text-muted">{GROUPS[r.group].label}{r.own ? "" : " (market-wide)"}: </span>
                      {r.url ? <a className="underline" href={r.url} target="_blank" rel="noreferrer">{r.title}</a> : r.title}
                      <span className="block text-[10px] text-muted">Source: {r.source}{r.session && r.session !== r.date ? ` · measured on ${r.session}` : ""}</span>
                    </td>
                    {moveCell(r.dayMove, r.future)}
                    {moveCell(r.next5, r.future)}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="mt-2 text-xs text-muted">
            {unit === "points" ? "Moves are in points of chance (62 to 66 in 100 is +4.0 pts). " : ""}Move that session: the close against the close before it, on the event's own day (the next session for news after the close and for days with no trading). Next 5 sessions: the close five sessions later against that session's close; blank until five sessions have passed. These say what followed each event, once. They are not a typical move for the event type and not a forecast.
          </p>
        </>
      )}
    </Fold>
  );
}

/**
 * The flags laid over a small hand-drawn chart (the Swing drawer's setup chart, a bet's price history): put it inside
 * a `relative` box that holds the chart. `xFrac` gives a row's place across that box (0 left edge, 1 right edge) or
 * null when the row is not on the chart. The flags are real buttons along the bottom edge, each with a faint line up
 * the chart; hover shows the card and a click or tap pins it.
 */
export function CatalystOverlay({ rows, xFrac, unit = "ratio" }: { rows: readonly EventRow[]; xFrac: (r: EventRow) => number | null; unit?: MoveUnit }) {
  const box = useRef<HTMLDivElement | null>(null);
  const [width, setWidth] = useState(0);
  const [hover, setHover] = useState<EventStack | null>(null);
  const [pin, setPin] = useState<EventStack | null>(null);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const measure = () => setWidth(el.clientWidth);
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const stacks = useMemo(() => {
    if (!width) return [];
    const place = new Map<number, number>();
    const on = rows.filter((r) => {
      const f = xFrac(r);
      if (f == null || !Number.isFinite(f) || f < 0 || f > 1) return false;
      place.set(r.t, f * width);
      return true;
    });
    return stackRows(on, (t) => place.get(t) ?? Number.NaN);
  }, [rows, xFrac, width]);
  useEffect(() => {
    setHover(null);
    setPin(null);
  }, [rows]);
  const shown = pin ?? hover;
  return (
    <div ref={box} className="pointer-events-none absolute inset-0">
      {stacks.map((s) => {
        const color = TONE_VAR[stackTone(s)];
        const text = s.rows.length > 1 ? String(s.rows.length) : GROUPS[s.rows[0].group].glyph;
        const on = shown?.t === s.t;
        return (
          <div key={s.t} className="absolute inset-y-0" style={{ left: s.x }}>
            <span className="absolute bottom-3 top-0 w-px" style={{ background: color, opacity: on ? 0.9 : 0.35 }} aria-hidden="true" />
            <button
              type="button"
              aria-label={`${s.rows.length} catalyst${s.rows.length === 1 ? "" : "s"} on ${longDay(s.rows[0].date)}: ${s.rows.slice(0, 3).map((r) => r.title).join("; ")}`}
              aria-pressed={pin?.t === s.t}
              onMouseEnter={() => setHover(s)}
              onMouseLeave={() => setHover(null)}
              onFocus={() => setHover(s)}
              onBlur={() => setHover(null)}
              onClick={() => setPin((cur) => (cur?.t === s.t ? null : s))}
              className="pointer-events-auto absolute bottom-0 flex h-6 w-6 -translate-x-1/2 items-end justify-center"
            >
              <span className={`flex h-3 min-w-3.5 items-center justify-center rounded-sm px-0.5 text-[9px] font-bold leading-none text-bg ${on ? "ring-1 ring-fg" : ""}`} style={{ background: color }}>{text}</span>
            </button>
          </div>
        );
      })}
      {shown && <CatalystCard stack={shown} left={shown.x} width={width || 320} pinned={!!pin} onClose={() => setPin(null)} unit={unit} />}
    </div>
  );
}
