import { useEffect, useMemo, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { loadDriversForStock, loadDriversView, unpackDriversLoad, type DriversLoad, type DriversStockLoad } from "@/lib/drivers.functions";
import { loadMacro, type MacroReading } from "@/lib/macro.functions";
import { sharedPageRead } from "@/lib/shared-read";
import { driversHistory } from "@/lib/drivers-results";
import { driversWeightedHistory } from "@/lib/drivers-weighted-results";
import { WEIGHTED_ID, countLine, driversCall, wFactsOf, type DriversCall, type WeightedHistory } from "@/lib/drivers-weighted";
import { ENGINES, FEATURES, HISTORY_ID, FORWARD_ID, NOT_ADVICE, NO_EDGE_WORDS, UNTESTED, barFeatures, dash, type DriversHistory, type FeatureId } from "@/lib/drivers";
import {
  FILTER_WORDS,
  NO_FILTERS,
  SORT_WORDS,
  TESTED,
  agreement,
  engineCards,
  outlook,
  passesFilters,
  revalueList,
  sortDrivers,
  stripOf,
  type DriverFilters,
  type DriverInput,
  type DriverSort,
  type EngineCard,
  type MacroInput,
  type Reading,
  type Strip,
} from "@/lib/drivers-live";
import { Panel, PanelHeader } from "@/components/ui/panel";
import { Pill } from "@/components/ui/pill";
import { Fold } from "@/components/ui/fold";
import { InfoPop } from "@/components/ui/info-pop";
import { WatchStar } from "@/components/watch-star";
import { fmtPct, toneOfText } from "@/components/ui/format";
import { signedFixed } from "@/lib/signed-text";

// "What's pushing this stock" (owner 2026-12-06): the twelve driver engines as cards, bullish and bearish forces with
// a source and date per number, an independence count (clusters, not indicators), the honest Outlook and the dated
// catalysts that could make the market re-value a stock. Registers 2026-12-07-drivers-ensemble-history and -forward.
// No buy or sell, no sizing, no orders.

/** A stored ISO time as New York time ("Dec 7, 07:32 PM"), like the Explosive board's line; it read in UTC, so an evening build looked like tomorrow (bug sweep 2026-12-07). */
const nyTime = (iso: string) => {
  const t = Date.parse(iso);
  return Number.isFinite(t) ? new Date(t).toLocaleString("en-US", { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "America/New_York" }) : dash;
};

type Open = (m: { id: string; name: string; kind: "equity" | "crypto" | "futures" }) => void;
type List = "explosive" | "under10";
const H: DriversHistory = driversHistory;
const W: WeightedHistory = driversWeightedHistory;

// ------------------------------------------------------------------ shared loads (one request per list for every component)

const viewPromises = new Map<List, { at: number; p: Promise<DriversLoad> }>();
let macroPromise: { at: number; p: Promise<MacroInput | null> } | null = null;

function useDriversLoad(list: List): DriversLoad | null | undefined {
  const fetchView = useServerFn(loadDriversView);
  const [load, setLoad] = useState<DriversLoad | null | undefined>(undefined);
  useEffect(() => {
    let live = true;
    const kept = viewPromises.get(list);
    const entry = kept && Date.now() - kept.at < 5 * 60_000 ? kept : { at: Date.now(), p: fetchView({ data: { list } }).then(unpackDriversLoad) };
    viewPromises.set(list, entry);
    entry.p.then((l) => live && setLoad(l)).catch(() => live && setLoad(null));
    return () => {
      live = false;
    };
  }, [fetchView, list]);
  return load;
}

function useMacro(): MacroInput | null {
  const fetchMacro = useServerFn(loadMacro);
  const [m, setM] = useState<MacroInput | null>(null);
  useEffect(() => {
    let live = true;
    if (!macroPromise || Date.now() - macroPromise.at > 30 * 60_000) macroPromise = { at: Date.now(), p: sharedPageRead("macro-readings", () => fetchMacro()).then((rows: MacroReading[]) => rows as MacroInput).catch(() => null) };
    macroPromise.p.then((x) => live && setM(x));
    return () => {
      live = false;
    };
  }, [fetchMacro]);
  return m;
}

type Row = { d: DriverInput; s: Strip; cards: EngineCard[] };

function rowsOf(view: DriversLoad["view"], macro: MacroInput | null): Row[] {
  return (view?.rows ?? []).map((d) => {
    const cards = engineCards(d, macro);
    return { d, s: { ...stripOf(d, cards, H), call: d.kind === "equity" ? driversCall(wFactsOf(d), W) : null }, cards };
  });
}

/** Symbol -> strip, for the one-line drivers summary inside the Explosive and Under $10 tables. */
export function useDriversMap(list: List): Map<string, Strip> | null {
  const load = useDriversLoad(list);
  const macro = useMacro();
  return useMemo(() => (load?.view ? new Map(rowsOf(load.view, macro).map((r) => [r.d.symbol, r.s])) : null), [load, macro]);
}

// ------------------------------------------------------------------ small pieces

const signed = (x: number | null | undefined, d = 1) => (x == null || !Number.isFinite(x) ? dash : fmtPct(x, d));
const money = (x: number | null | undefined) => (x == null || !Number.isFinite(x) ? dash : x >= 1e9 ? `$${(x / 1e9).toFixed(2)}B` : x >= 1e6 ? `$${(x / 1e6).toFixed(1)}M` : x >= 1e3 ? `$${(x / 1e3).toFixed(0)}K` : `$${x.toFixed(0)}`);
const price = (x: number | null | undefined) => (x == null || !Number.isFinite(x) ? dash : `$${x >= 1 ? x.toFixed(2) : x.toFixed(4)}`);

const TAG_STYLE: Record<Reading["tag"]["word"], string> = {
  "Tested: passed": "border-up/60 text-up",
  "Tested: passed in part": "border-primary/50 text-primary",
  "Tested: no edge": "border-border text-muted",
  "Tested: points the other way": "border-down/50 text-down",
  "Being tested": "border-dashed border-primary/40 text-primary/80",
  Context: "border-transparent text-muted",
  Untested: "border-border text-muted",
};

/** Shorter words for the pill; the full verdict, its numbers and the register id are in the pill's hover note. */
const TAG_SHORT: Partial<Record<Reading["tag"]["word"], string>> = { "Tested: points the other way": "Tested: other way", Context: "context" };

function TagPill({ r }: { r: Reading }) {
  return (
    <span title={`${r.tag.note}${r.tag.registerId ? ` Register ${r.tag.registerId}.` : ""}`} className={`whitespace-nowrap rounded border px-1 text-[10px] ${TAG_STYLE[r.tag.word]}`}>
      {TAG_SHORT[r.tag.word] ?? r.tag.word}
    </span>
  );
}

/** A signal (one independent group) is as strong as its best-tested reading. */
const RANK: Record<Reading["tag"]["word"], number> = { "Tested: passed": 5, "Tested: passed in part": 4, "Being tested": 3, "Tested: no edge": 2, "Tested: points the other way": 1, Untested: 1, Context: 0 };
const groupRank = (g: readonly Reading[]) => g.reduce((m, r) => Math.max(m, RANK[r.tag.word]), 0);
export type GroupStatus = "passed" | "part" | "testing" | "noEdge" | "other";
export function groupStatus(g: readonly Reading[]): GroupStatus {
  const best = groupRank(g);
  return best === 5 ? "passed" : best === 4 ? "part" : best === 3 ? "testing" : best === 2 ? "noEdge" : "other";
}

/** "1 passed a test · 3 tested, no edge · 2 being tested" for one side's groups; empty parts are left out. */
export function statusWords(groups: readonly Reading[][]): string {
  const c: Record<GroupStatus, number> = { passed: 0, part: 0, testing: 0, noEdge: 0, other: 0 };
  for (const g of groups) c[groupStatus(g)]++;
  return [
    c.passed ? `${c.passed} passed a test` : "",
    c.part ? `${c.part} passed in part` : "",
    c.noEdge ? `${c.noEdge} tested, no edge` : "",
    c.testing ? `${c.testing} being tested` : "",
    c.other ? `${c.other} not tested` : "",
  ]
    .filter(Boolean)
    .join(" · ");
}

/** How many of the leading side's signals passed (in full) a test, for the one-line strip. */
function passedCount(s: Strip): number {
  const groups = s.direction === "bearish" ? s.detail.bear : s.detail.bull;
  return groups.filter((g) => groupStatus(g) === "passed").length;
}

function ReadingLine({ r }: { r: Reading }) {
  return (
    <li className="flex flex-wrap items-baseline gap-x-1.5">
      <span className="font-medium">{r.label}</span>
      <span>{r.value}</span>
      <TagPill r={r} />
      <span className="text-muted">
        {r.src}
        {r.at ? `, ${r.at}` : ""}
      </span>
    </li>
  );
}

function GroupList({ title, groups, tone }: { title: string; groups: Reading[][]; tone: string }) {
  if (!groups.length) return null;
  return (
    <div className="mt-1.5">
      <div className={`font-semibold ${tone}`}>
        {title} ({groups.length})
      </div>
      <div className="text-muted">{statusWords(groups)}</div>
      <ol className="mt-0.5 list-decimal space-y-1 pl-4">
        {[...groups].sort((x, y) => groupRank(y) - groupRank(x)).map((g, i) => (
          <li key={i}>
            <ul className="space-y-0.5">
              {g.map((r) => (
                <ReadingLine key={r.key} r={r} />
              ))}
            </ul>
            {g.length > 1 ? <div className="text-muted">These {g.length} move together on history, so they count as one.</div> : null}
          </li>
        ))}
      </ol>
    </div>
  );
}

/** The weighted lean's own test, in a few plain words, for the row and the popover. */
const W_FAILED = W.status === "scored" && !W.horizons.some((h) => h.verdict === "passed");

/** "lean up" in the page's normal colour unless the weighted lean passed its test at that horizon (2026-12-07-drivers-weighted-history). */
function LeanText({ c }: { c: DriversCall | null | undefined }) {
  if (!c || c.word === "nothing read") return <span className="text-muted">nothing read</span>;
  const tone = c.testedH ? (c.word === "lean up" ? "text-up" : c.word === "lean down" ? "text-down" : "") : "";
  return (
    <span title={c.trust}>
      <span className={`font-medium ${tone}`}>{c.word}</span>
      <span className="text-muted"> · {c.testedH ? `tested, passed at ${c.testedH} sessions` : W.status === "scored" ? "failed its test, description only" : "not tested yet, description only"}</span>
    </span>
  );
}

/** The short answer block: the lean, how far to trust it, and the readings with the weight each carries. */
function LeanAnswer({ c }: { c: DriversCall | null | undefined }) {
  if (!c) return null;
  const h5 = W.horizons.find((h) => h.h === 5);
  const h20 = W.horizons.find((h) => h.h === 20);
  const pts = (x: number | null | undefined) => (x == null ? dash : `${signedFixed(x * 100, 2)} points`);
  return (
    <div className="space-y-1">
      <div className="font-semibold">
        Drivers: <LeanText c={c} />
      </div>
      <p className="text-muted">{c.trust}</p>
      {c.fired.length ? (
        <ul className="space-y-0.5">
          {c.fired.map((f) => (
            <li key={f.key}>
              {f.label}: leans {f.lean > 0 ? "up" : "down"}, weight {f.w.toFixed(1)} (its own record before {h5?.weightsAsOf ?? dash})
              {f.w * f.lean < 0 ? <span className="text-muted"> — its record pointed the other way, so it counts the other way</span> : null}
            </li>
          ))}
        </ul>
      ) : null}
      {W.status === "scored" ? (
        <p className="text-muted">
          The test ({WEIGHTED_ID}): direction against the base rate and the called side against the same-day average after a 0.5% cost, 2022-2026, both halves. 5 sessions: {h5?.verdict ?? dash} (early {pts(h5?.early.hit)}, t {h5?.early.tHit ?? dash}; late {pts(h5?.late.hit)}, t {h5?.late.tHit ?? dash}). 20 sessions: {h20?.verdict ?? dash} (early {pts(h20?.early.hit)}, t {h20?.early.tHit ?? dash}; late {pts(h20?.late.hit)}, t {h20?.late.tHit ?? dash}). Lean score {c.s5 == null ? dash : c.s5.toFixed(1)} at 5 sessions, {c.s20 == null ? dash : c.s20.toFixed(1)} at 20.
        </p>
      ) : null}
    </div>
  );
}

/** The ⓘ beside "Drivers": the short answer first, then every reading behind it, with value, source, as-of and test status. */
function DriversInfo({ s }: { s: Strip }) {
  const d = s.detail;
  return (
    <InfoPop label={`What the drivers for ${s.symbol} are`}>
      <div className="font-semibold">What is pushing {s.symbol}</div>
      <div className="mt-1 border-b border-border pb-1.5">
        <LeanAnswer c={s.call} />
      </div>
      <div className="mt-1.5 text-muted">
        Counted another way: {s.bull} independent signal{s.bull === 1 ? "" : "s"} up, {s.bear} down ({passedCount(s) ? `${passedCount(s)} passed a test of its own` : "none passed a test of its own"}; the count itself does not predict). Each numbered item is one independent signal: readings that moved together across stocks on history (|rho| 0.5 or more) count once.
      </div>
      <GroupList title="Bullish forces" groups={d.bull} tone="" />
      <GroupList title="Bearish forces" groups={d.bear} tone="" />
      {d.mixed.length ? <GroupList title="Pulling both ways (not counted)" groups={d.mixed} tone="text-muted" /> : null}
      {d.marketWide.length ? (
        <div className="mt-1.5">
          <div className="font-semibold text-muted">Market-wide (same for every stock, not counted)</div>
          <ul className="mt-0.5 space-y-0.5">
            {d.marketWide.map((r) => (
              <ReadingLine key={r.key} r={r} />
            ))}
          </ul>
        </div>
      ) : null}
      <div className="mt-1.5 space-y-0.5 border-t border-border pt-1.5">
        <div>
          <span className="text-muted">Next catalyst: </span>
          {s.nextCatalyst ? `${s.nextCatalyst.what} ${s.nextCatalyst.date} (${s.nextCatalyst.days === 0 ? "today" : `in ${s.nextCatalyst.days} day${s.nextCatalyst.days === 1 ? "" : "s"}`})` : dash}
        </div>
        <div>
          <span className="text-muted">Squeeze stages on: </span>
          {s.squeezeStage != null ? `${s.squeezeStage} of 5${s.squeezeScore != null ? ` (setup score ${s.squeezeScore.toFixed(1)} of 6)` : ""}` : dash}
        </div>
        <div>
          <span className="text-muted">Dilution: </span>
          {s.dilution90 === true ? <span className="text-down">an offering or a 20%+ rise in shares seen</span> : s.dilution90 === false ? "none seen" : dash}
        </div>
        <div>
          <span className="text-muted">Chance of a higher close in 5 trading days: </span>
          {s.outlook5 ? s.outlook5.words : dash}
        </div>
      </div>
      <div className="mt-1.5 text-muted">
        Labels: passed = beat the same-day average after a 0.5% cost on history; in part = real but too small to trade, or only part of the claim; no edge = tested and failed; being tested = no free history here, so it is written down every session from 2026-12-08 and judged later. Hover a label for its numbers. Not advice: no buy or sell, no sizing.
      </div>
    </InfoPop>
  );
}

/** One line under a row of the Explosive or Under $10 table: the lean first, how far to trust it, details in the ⓘ. */
export function DriversStrip({ symbol, map }: { symbol: string; map: Map<string, Strip> | null }) {
  if (!map) return null;
  const s = map.get(symbol.toUpperCase());
  if (!s) return <div className="mt-0.5 text-xs text-muted">Drivers: not read</div>;
  return (
    <div className="mt-0.5 flex flex-wrap items-center gap-x-2 text-xs">
      <span className="inline-flex items-center gap-1 text-muted">
        Drivers: <DriversInfo s={s} />
      </span>
      <LeanText c={s.call} />
      {s.nextCatalyst && <span className="text-muted">next: {s.nextCatalyst.what} {s.nextCatalyst.date}</span>}
      {s.dilution90 === true && <span className="text-down">sold new shares in the last 90 days</span>}
    </div>
  );
}

// ------------------------------------------------------------------ cards

function CardGrid({ cards }: { cards: EngineCard[] }) {
  return (
    <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
      {cards.map((c) => (
        <div key={c.id} className="min-w-0 rounded-lg border border-border p-2.5">
          <div className="flex items-baseline justify-between gap-2">
            <h4 className="text-sm font-semibold">{c.name}</h4>
            <span className="text-[11px] text-muted">
              {c.applies ? (
                <>
                  <span className="text-up">{c.bull} bullish</span> · <span className="text-down">{c.bear} bearish</span>
                </>
              ) : (
                "n/a"
              )}
            </span>
          </div>
          {c.note && <p className="mt-1 text-xs text-muted">{c.note}</p>}
          {c.applies && !c.readings.length && !c.note && <p className="mt-1 text-xs text-muted">{dash} nothing read for this stock</p>}
          {c.readings.length > 0 && (
            <ul className="mt-1 space-y-1 text-xs">
              {c.readings.map((r) => (
                <li key={r.key} className="min-w-0">
                  <span className={r.lean > 0 ? "text-up" : r.lean < 0 ? "text-down" : "text-muted"} aria-label={r.lean > 0 ? "bullish force" : r.lean < 0 ? "bearish force" : "context"}>
                    {r.lean > 0 ? "▲" : r.lean < 0 ? "▼" : "·"}
                  </span>{" "}
                  <span className="font-medium">{r.label}:</span> <span className="tabular-nums">{r.value}</span> <TagPill r={r} />
                  <div className="truncate text-[10px] text-muted" title={`${r.src} · ${r.at ?? dash}`}>
                    {r.src} · {r.at ?? dash}
                  </div>
                </li>
              ))}
            </ul>
          )}
          {c.missing.length > 0 && <p className="mt-1 text-[10px] text-muted">Not read: {c.missing.join(" ")}</p>}
          <p className="mt-1 truncate text-[10px] text-muted" title={c.feeds}>Feeds: {c.feeds}</p>
        </div>
      ))}
    </div>
  );
}

function OutlookBlock({ d, ranks }: { d: DriverInput; ranks?: { dtc: number | null; calls: number | null } }) {
  const lines = outlook(d, H, ranks);
  return (
    <div className="space-y-1 text-sm">
      <h4 className="font-semibold">Outlook</h4>
      <ul className="space-y-0.5 text-xs">
        {lines.map((l) => (
          <li key={l.h}>
            <span className="font-medium">{l.h} session{l.h === 1 ? "" : "s"}:</span> {l.words}
          </li>
        ))}
      </ul>
      <p className="text-[11px] text-muted">
        Ranges: no weekly range is shown for single stocks (2026-12-02-stock-weekly-ranges did not pass); the stock page's 12-month range passed its test (2026-12-02-price-target-12m). Squeeze chances only as the squeeze panel shows them (2026-12-07-squeeze-setup-history: bigger moves both ways, not direction). Never a buy or sell.
      </p>
    </div>
  );
}

function RevalueBlock({ d }: { d: DriverInput }) {
  const list = revalueList(d);
  const name = (id: string) => ENGINES.find((e) => e.id === id)?.name ?? id;
  return (
    <div className="text-sm">
      <h4 className="font-semibold">When the market may re-value this stock</h4>
      {list.length ? (
        <ul className="mt-1 space-y-0.5 text-xs">
          {list.slice(0, 12).map((r, i) => (
            <li key={`${r.date}-${i}`}>
              <span className="tabular-nums">{r.date}</span> · {r.what} <span className="text-muted">→ tests {r.engines.map(name).join(", ")} · {r.confidence} · {r.source}</span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-1 text-xs text-muted">{dash} no dated catalyst read for the next 30 days.</p>
      )}
      <p className="mt-1 text-[11px] text-muted">Display only: which engines a dated event would put to the test. {UNTESTED}</p>
    </div>
  );
}

function AgreementBlock({ cards }: { cards: EngineCard[] }) {
  const a = agreement(cards, H.clusters ?? []);
  return (
    <div className="text-sm">
      <h4 className="font-semibold">
        {a.direction === "none" ? "No force read" : a.direction === "mixed" ? `Mixed: ${a.bull} independent bullish, ${a.bear} bearish` : `${Math.max(a.bull, a.bear)} independent signals agree (${a.direction})`}
      </h4>
      <ul className="mt-1 space-y-0.5 text-xs">
        {a.bullClusters.map((c, i) => (
          <li key={`b${i}`}>▲ {c.join(" + ")}</li>
        ))}
        {a.bearClusters.map((c, i) => (
          <li key={`r${i}`}>▼ {c.join(" + ")}</li>
        ))}
      </ul>
      <p className="mt-1 text-[11px] text-muted">
        Readings that move together across stocks (Spearman |rho| ≥ 0.5 on history, {H.status === "scored" ? `${H.coverage.sampleDates} dates` : "history not scored yet"}) are one underlying event and count once. Agreement is a description, not a forecast: {TESTED.learnedScore.note}
      </p>
    </div>
  );
}

/** Everything for one stock: outlook, agreement, the twelve cards and the re-value list. */
export function DriverDetail({ d, macro, ranks }: { d: DriverInput; macro: MacroInput | null; ranks?: { dtc: number | null; calls: number | null } }) {
  const cards = useMemo(() => engineCards(d, macro), [d, macro]);
  const call = useMemo(() => (d.kind === "equity" ? driversCall(wFactsOf(d), W) : null), [d]);
  return (
    <div className="space-y-3">
      {call ? (
        <div className="rounded-md border border-border p-2 text-xs">
          <LeanAnswer c={call} />
        </div>
      ) : null}
      <div className="grid gap-3 lg:grid-cols-3">
        <OutlookBlock d={d} ranks={ranks} />
        <AgreementBlock cards={cards} />
        <RevalueBlock d={d} />
      </div>
      <CardGrid cards={cards} />
    </div>
  );
}

// ------------------------------------------------------------------ the list (Explosive and Under $10 tabs)

/** The section's one plain answer: how the leans split, and whether the lean is a tested call or a description. */
function LeanSummary({ rows }: { rows: Row[] }) {
  const n = (w: DriversCall["word"]) => rows.filter((r) => r.s.call?.word === w).length;
  const tested = W.horizons.filter((h) => h.verdict === "passed").map((h) => h.h);
  return (
    <p className="mt-2 text-sm">
      <span className="font-medium">Drivers: {n("lean up")} lean up, {n("lean down")} lean down, {n("mixed")} mixed.</span>{" "}
      <span className="text-muted">
        {W.status !== "scored"
          ? "The weighted lean has not been scored on history yet, so every lean is description only."
          : W_FAILED
            ? `How far to trust it: not at all as a forecast. Weighting each reading by its own earlier record failed its history test at 5 and 20 sessions (${WEIGHTED_ID}), so every lean here is a description.`
            : `How far to trust it: the lean passed its history test at ${tested.join(" and ")} sessions (${WEIGHTED_ID}); a lean, not a promise.`}
      </span>
    </p>
  );
}

const PAGE = 40;

export function DriversBoard({ list, onOpen }: { list: List; onOpen?: Open }) {
  const load = useDriversLoad(list);
  const macro = useMacro();
  const [filters, setFilters] = useState<DriverFilters>(NO_FILTERS);
  const [sort, setSort] = useState<DriverSort>(list === "under10" ? "dollarVol" : "agree");
  const [desc, setDesc] = useState(true);
  const [open, setOpen] = useState<string | null>(null);
  const [shown, setShown] = useState(PAGE);
  const all = useMemo(() => rowsOf(load?.view ?? null, macro), [load, macro]);
  const stocks = useMemo(() => sortDrivers(all.filter((r) => r.d.kind === "equity" && passesFilters(r.s, filters)), sort, desc), [all, filters, sort, desc]);
  const assets = all.filter((r) => r.d.kind !== "equity");
  const view = load?.view ?? null;
  const under10 = list === "under10";
  const th = "py-1 pr-3 font-medium align-bottom";
  const head = (k: DriverSort, label: string, title?: string) => (
    <th className={th} title={title}>
      <button type="button" className="text-left hover:underline" onClick={() => (sort === k ? setDesc(!desc) : (setSort(k), setDesc(k !== "symbol" && k !== "catalyst" ? true : k === "catalyst")))}>
        {label}
        {sort === k ? (desc ? " ↓" : " ↑") : ""}
      </button>
    </th>
  );
  return (
    <Panel label="What's pushing these stocks">
      <PanelHeader eyebrow={under10 ? "Under $10 · twelve driver engines" : "Stocks only · twelve driver engines (coins and futures: first section of this tab)"} title="What's pushing these stocks" aside={view?.day ? <Pill tone="muted">Session {view.day}</Pill> : null}>
        Each row leads with the Drivers lean (up, down or mixed) and how far to trust it, then the next catalyst and the squeeze stage{under10 ? ", with dilution, liquidity, halts and reverse splits up front" : ""}. Open a row for all twelve engines. {NOT_ADVICE}
      </PanelHeader>
      <div className="px-4 py-3 sm:px-5">
        {load === undefined ? (
          <p className="text-sm text-muted">Loading the drivers…</p>
        ) : !view ? (
          <p className="text-sm text-muted">The drivers did not load{load?.unavailable ? ` (${load.unavailable})` : ""}.</p>
        ) : (
          <>
            <div className="flex flex-wrap items-center gap-2">
              {(Object.keys(FILTER_WORDS) as Array<keyof DriverFilters>).map((k) => (
                <label key={k} className="flex min-h-9 items-center gap-1 text-xs">
                  <input type="checkbox" checked={filters[k]} onChange={(e) => (setFilters({ ...filters, [k]: e.target.checked }), setShown(PAGE))} /> {FILTER_WORDS[k]}
                </label>
              ))}
              <label className="flex items-center gap-1 text-xs text-muted">
                Sort
                <select className="min-h-9 rounded-md border border-border bg-bg px-2 text-xs text-fg" value={sort} onChange={(e) => setSort(e.target.value as DriverSort)}>
                  {(Object.keys(SORT_WORDS) as DriverSort[]).map((k) => (
                    <option key={k} value={k}>{SORT_WORDS[k]}</option>
                  ))}
                </select>
              </label>
              <button type="button" className="min-h-9 rounded-md border border-border px-2 text-xs" onClick={() => setDesc(!desc)} aria-label="Reverse the order">
                {desc ? "High first" : "Low first"}
              </button>
            </div>
            <LeanSummary rows={stocks} />
            <p className="mt-2 text-xs text-muted">
              {stocks.length.toLocaleString("en-US")} of {all.filter((r) => r.d.kind === "equity").length.toLocaleString("en-US")} stocks · built {nyTime(view.builtAt)} New York time from stored readings{view.notes.length ? ` · not read: ${view.notes.join("; ")}` : ""}
            </p>
            {/* Phones: one card a stock. */}
            <ul className="mt-2 space-y-2 sm:hidden">
              {stocks.slice(0, shown).map((r) => (
                <li key={r.d.symbol} className="rounded-lg border border-border p-2.5 text-sm">
                  <div className="flex items-baseline justify-between gap-2">
                    <button type="button" className="cell-tap font-mono font-semibold hover:underline" onClick={() => onOpen?.({ id: r.d.symbol, name: r.d.name, kind: "equity" })}>{r.d.symbol}</button>
                    <span className="font-mono">{price(r.d.price?.v)} <span className={toneOfText(signed(r.d.chg?.v))}>{signed(r.d.chg?.v)}</span></span>
                  </div>
                  <p className="truncate text-xs text-muted">{r.d.name}</p>
                  <div className="mt-1 space-y-0.5 text-xs">
                    <div>Drivers: <LeanText c={r.s.call} /></div>
                    <div>{r.s.nextCatalyst ? `${r.s.nextCatalyst.what} ${r.s.nextCatalyst.date} (${r.s.nextCatalyst.days} days)` : <span className="text-muted">no catalyst read</span>}</div>
                    <div className="text-muted">Squeeze {r.s.squeezeStage != null ? `${r.s.squeezeStage}/5` : dash}{under10 ? ` · ${money(r.d.dollarVol?.v)} a day · dilution ${r.d.supply?.dilution ?? dash}${r.d.halts?.count60 ? ` · ${r.d.halts.count60} halts` : ""}${r.d.supply?.reverseSplit ? ` · reverse split ${r.d.supply.reverseSplit.day}` : ""}` : ""}</div>
                  </div>
                  <button type="button" className="mt-1 min-h-9 text-xs text-primary" aria-expanded={open === r.d.symbol} onClick={() => setOpen(open === r.d.symbol ? null : r.d.symbol)}>
                    {open === r.d.symbol ? "Hide the twelve engines" : "Show the twelve engines"}
                  </button>
                  {open === r.d.symbol && <div className="mt-2"><DriverDetail d={r.d} macro={macro} ranks={view.ranks[r.d.symbol]} /></div>}
                </li>
              ))}
            </ul>
            {/* Wider screens: the sortable table, a row opens to its twelve engines. */}
            <div className="mt-2 hidden overflow-x-auto sm:block">
              <table className="w-full min-w-[60rem] text-left text-xs">
                <thead className="text-muted">
                  <tr>
                    <th className={th} />
                    {head("symbol", "Stock")}
                    {head("price", "Price")}
                    {head("agree", "Drivers lean", "Each reading weighted by its own earlier record (2026-12-07-drivers-weighted-history). Sorted by independent signals agreeing.")}
                    {head("catalyst", "Next catalyst")}
                    {head("squeeze", "Squeeze", "Squeeze setup score and stages on (of 5). Fuel, both ways.")}
                    {under10 && <th className={th}>Dilution · reverse split · halts</th>}
                    {head("dollarVol", under10 ? "Liquidity ($ a day)" : "$ a day")}
                    {head("ret20", "20 sessions")}
                  </tr>
                </thead>
                <tbody>
                  {stocks.slice(0, shown).map((r) => (
                    <RowView key={r.d.symbol} r={r} under10={under10} open={open === r.d.symbol} onToggle={() => setOpen(open === r.d.symbol ? null : r.d.symbol)} onOpen={onOpen} macro={macro} ranks={view.ranks[r.d.symbol]} />
                  ))}
                </tbody>
              </table>
            </div>
            {stocks.length > shown && (
              <button type="button" className="mt-2 min-h-9 rounded-md border border-border px-3 text-xs" onClick={() => setShown(shown + PAGE)}>
                Show {Math.min(PAGE, stocks.length - shown)} more
              </button>
            )}
            {assets.length > 0 && (
              <Fold summary="Coins, commodities and currencies: the engines that apply" hint={`${assets.length} assets · n/a for the rest`} className="mt-3" inset>
                <div className="space-y-3 p-3">
                  {assets.map((r) => (
                    <div key={r.d.symbol}>
                      <h4 className="text-sm font-semibold">{r.d.name} <span className="text-xs font-normal text-muted">{r.d.symbol} · {r.d.kind}</span></h4>
                      <DriverDetail d={r.d} macro={macro} />
                    </div>
                  ))}
                </div>
              </Fold>
            )}
            <Fold lazy summary="How the drivers are read" hint="engines, leans, independence and the tests" className="mt-3" inset>
              <Method tally={load?.tally ?? null} />
            </Fold>
          </>
        )}
      </div>
    </Panel>
  );
}

function RowView({ r, under10, open, onToggle, onOpen, macro, ranks }: { r: Row; under10: boolean; open: boolean; onToggle: () => void; onOpen?: Open; macro: MacroInput | null; ranks?: { dtc: number | null; calls: number | null } }) {
  const sup = r.d.supply;
  return (
    <>
      <tr className="border-t border-border align-top">
        <td className="py-1.5 pr-1">
          <button type="button" className="min-h-6 min-w-6 text-muted" aria-expanded={open} aria-label={open ? "Hide the twelve engines" : "Show the twelve engines"} onClick={onToggle}>
            {open ? "▾" : "▸"}
          </button>
        </td>
        <td className="py-1.5 pr-3">
          <span className="inline-flex items-center gap-1">
            <WatchStar symbol={r.d.symbol} name={r.d.name} kind="equity" />
            <button type="button" className="cell-tap font-semibold hover:underline" onClick={() => onOpen?.({ id: r.d.symbol, name: r.d.name, kind: "equity" })}>{r.d.symbol}</button>
          </span>
          <div className="max-w-[12rem] truncate text-muted" title={`${r.d.name} · ${r.d.sector ?? dash}`}>{r.d.name}</div>
        </td>
        <td className="py-1.5 pr-3 tabular-nums">
          {price(r.d.price?.v)}
          <div className={toneOfText(signed(r.d.chg?.v))}>{signed(r.d.chg?.v)}</div>
        </td>
        <td className="py-1.5 pr-3">
          <LeanText c={r.s.call} />
          <div className="text-muted">{countLine(r.s.call?.word, r.s.bull, r.s.bear)}</div>
        </td>
        <td className="py-1.5 pr-3">{r.s.nextCatalyst ? <span>{r.s.nextCatalyst.what}<div className="text-muted">{r.s.nextCatalyst.date} · {r.s.nextCatalyst.days} days</div></span> : <span className="text-muted">{dash}</span>}</td>
        <td className="py-1.5 pr-3 tabular-nums">{r.s.squeezeScore != null ? r.s.squeezeScore.toFixed(1) : dash}<div className="text-muted">{r.s.squeezeStage != null ? `${r.s.squeezeStage}/5 stages` : dash}</div></td>
        {under10 && (
          <td className="py-1.5 pr-3">
            <div className={sup?.dilution === "seen" ? "text-down" : ""}>Dilution {sup?.dilution ?? dash}{sup?.offerings365 ? ` (${sup.offerings365} offering papers)` : ""}</div>
            <div className="text-muted">{sup?.reverseSplit ? `Reverse split ${sup.reverseSplit.day}` : "No reverse split on file"}{sup?.listingNotice ? ` · listing notice ${sup.listingNotice}` : ""}</div>
            <div className="text-muted">{r.d.halts?.count60 ? `${r.d.halts.count60} halts in 60 days` : "No halts stored (60 days)"}</div>
          </td>
        )}
        <td className="py-1.5 pr-3 tabular-nums">{money(r.d.dollarVol?.v)}{under10 && <div className="text-muted" title="Bid-ask spread is paid data only">spread {dash}</div>}</td>
        <td className={`py-1.5 pr-3 tabular-nums ${toneOfText(signed(r.d.ret20?.v))}`}>{signed(r.d.ret20?.v)}</td>
      </tr>
      {open && (
        <tr className="border-t border-border bg-bg">
          <td colSpan={under10 ? 9 : 8} className="p-3">
            <DriverDetail d={r.d} macro={macro} ranks={ranks} />
          </td>
        </tr>
      )}
    </>
  );
}

function Method({ tally }: { tally: DriversLoad["tally"] }) {
  const passed = H.horizons.filter((h) => h.verdict === "passed").map((h) => `${h.h}`);
  return (
    <div className="space-y-2 p-3 text-sm">
      <p>
        <b>Engines.</b> {ENGINES.map((e) => e.name).join(", ")}. Each card shows the readings the site already stores for the stock, with source and date; a missing number is "{dash}". Order book, aggressive volume, borrow fee and bid-ask spread are paid data only. sec.gov, reddit and GDELT refuse this site, so 13F holdings, filings history and social chatter are not read.
      </p>
      <p>
        <b>Leans.</b> ▲ bullish and ▼ bearish follow the owner's list of forces with fixed lines (20-session change ±10%, within 5% of the 52-week high, volume 2x with the day's direction, call share top or bottom fifth, forecasts raised or cut, insiders bought or sold, dilution, offerings, reverse splits, going-concern doubt, listing notices, rising rates, wide credit, a high VIX). They are descriptions; every reading carries its own tag from the register.
      </p>
      <p>
        <b>Independence.</b> On {H.status === "scored" ? `${H.coverage.sampleDates} history dates (${H.coverage.from} to ${H.coverage.to})` : "history (not scored yet)"}, readings were ranked across stocks each date; those with |rho| ≥ 0.5 form one cluster: {(H.clusters ?? []).filter((c) => c.length > 1).map((c) => c.map((f) => FEATURES.find((x) => x.id === f)?.label ?? f).join(" + ")).join("; ") || dash}. Agreement counts clusters.
      </p>
      <p>
        <b>The ensemble test.</b> {H.headline} {passed.length ? `Passed: ${passed.join(", ")} sessions.` : `No horizon passed, so the Outlook shows the base rate and "${NO_EDGE_WORDS}".`} Register {HISTORY_ID}.
      </p>
      <ul className="list-disc space-y-0.5 pl-4 text-xs text-muted">
        {H.horizons.map((h) => (
          <li key={h.h}>
            {h.h} session{h.h === 1 ? "" : "s"}: {h.verdict}. Brier {h.brier.model ?? dash} vs base rate {h.brier.base ?? dash} and momentum {h.brier.momentum ?? dash} (gains {h.gainBase.mean ?? dash}, t {h.gainBase.t ?? dash}; {h.gainMom.mean ?? dash}, t {h.gainMom.t ?? dash}); calibration slope {h.calibration.slope ?? dash}; range coverage {h.quantiles.all.inside != null ? `${Math.round(h.quantiles.all.inside * 100)}% inside the 10-90 band` : dash} ({h.quantiles.verdict}). {h.why}
          </li>
        ))}
      </ul>
      <p>
        <b>The weighted lean.</b> {W.headline} Each reading counts by its own record on earlier dates only (a reading that pointed the other way counts the other way). {W.horizons.map((h) => `${h.h} sessions: ${h.why}`).join(" ")} Register {WEIGHTED_ID}.
      </p>
      <p className="text-xs text-muted">
        Already tested and quoted, not re-tested: {TESTED.learnedScore.note} {TESTED.momentum.note} {TESTED.callsTopFifth.note} {TESTED.squeezeSetup.note}
      </p>
      <p className="text-xs text-muted">
        Forward record ({FORWARD_ID}): {tally ? `${tally.written} sessions written, ${tally.graded} graded (${tally.stockSessions} stock-sessions)${tally.first ? ` since ${tally.first}` : ""}; judged at 60 counted sessions and 3,000 stock-sessions or on 2027-12-31. Nothing is judged yet.` : "starts with the 2026-12-07 session."}
      </p>
      <p className="text-xs text-muted">{H.missing.join(" ")}</p>
      <p className="text-xs text-muted">{NOT_ADVICE}</p>
    </div>
  );
}

// ------------------------------------------------------------------ the stock page

type BarLike = { t: number; c: number; h?: number; v?: number };

/** Chart readings from the page's own bars, for a stock on neither list (the same definitions as the history test). */
function withBars(d: DriverInput, bars: readonly BarLike[] | null | undefined): DriverInput {
  if (!bars || bars.length < 30 || (d.ret20 && d.above20)) return d;
  const close = bars.map((b) => b.c);
  const high = bars.map((b) => b.h ?? b.c);
  const volume = bars.every((b) => b.v != null) ? bars.map((b) => b.v as number) : null;
  const t = bars.length - 1;
  const f = barFeatures({ close, high, volume }, t);
  const at = new Date(bars[t].t).toISOString().slice(0, 10);
  const s = "Yahoo daily chart (this page)";
  const num = (x: number | null) => (x == null ? null : { v: x, src: s, at });
  const bool = (x: number | null) => (x == null ? null : { v: x === 1, src: s, at });
  return {
    ...d,
    price: d.price ?? num(close[t]),
    chg: d.chg ?? num(f.ret1),
    ret20: d.ret20 ?? num(f.ret20),
    fromHigh: d.fromHigh ?? num(f.fromHigh),
    rvol: d.rvol ?? num(f.rvol),
    above20: d.above20 ?? bool(f.above20),
    rvol2in5: d.rvol2in5 ?? bool(f.rvol2in5),
    up5: d.up5 ?? bool(f.up5),
    dollarVol: d.dollarVol ?? num(f.logDollarVol == null ? null : Math.exp(f.logDollarVol)),
  };
}

export function StockDriversCard({ symbol, bars }: { symbol: string; bars?: readonly BarLike[] | null }) {
  const fetchOne = useServerFn(loadDriversForStock);
  const macro = useMacro();
  const [load, setLoad] = useState<DriversStockLoad | null>(null);
  useEffect(() => {
    let live = true;
    setLoad(null);
    fetchOne({ data: { symbol } })
      .then((l) => live && setLoad(l))
      .catch(() => live && setLoad({ input: null, notes: [], unavailable: "The database did not answer." }));
    return () => {
      live = false;
    };
  }, [fetchOne, symbol]);
  const d = useMemo(() => (load?.input ? withBars(load.input, bars) : null), [load, bars]);
  return (
    <Panel label="What's pushing this stock">
      <PanelHeader eyebrow="Twelve driver engines" title="What's pushing this stock">
        Bullish and bearish forces from what the site stores, each with its source, date and test tag; independent signals counted once; the outlook only as its test allows. {NOT_ADVICE}
      </PanelHeader>
      <div className="px-4 py-3 sm:px-5">
        {!load ? <p className="text-sm text-muted">Loading…</p> : !d ? <p className="text-sm text-muted">Not read{load.unavailable ? `: ${load.unavailable}` : ""}.</p> : <DriverDetail d={d} macro={macro} />}
        {load?.notes.length ? <p className="mt-2 text-[11px] text-muted">Not read: {load.notes.join("; ")}</p> : null}
        <Fold lazy summary="How the drivers are read" hint="engines, leans, independence and the tests" className="mt-3" inset>
          <Method tally={null} />
        </Fold>
      </div>
    </Panel>
  );
}

export type { FeatureId };
