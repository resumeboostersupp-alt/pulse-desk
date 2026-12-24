// Options round 2 (2026-12-07): the Options tab's "Unusual options" view (the round's centrepiece), the index and crypto
// options strip, the per-stock options card with its unusual trades (asset panel), and the compact chain readings the
// Sentiment card shows. Display only: every reading here is untested or collecting, and none feeds a pick or a score.
import { TabLead } from "@/components/ui/tab-lead";
import { optionsLead } from "@/lib/tab-leads";
import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import { UntestedChip } from "@/components/ui/untested-chip";
import { useServerFn } from "@tanstack/react-start";
import { Bar, BarChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Fold } from "@/components/ui/fold";
import { Pill } from "@/components/ui/pill";
import { PhoneList } from "@/components/ui/phone-list";
import { ReadAt } from "@/components/ui/read-at";
import { EmptyState, ErrorState, Skeleton } from "@/components/ui/states";
import { nyTime } from "@/lib/feed-freshness";
import { useLivePrices } from "@/lib/use-live-prices";
import { GEX_ASSUMPTION, GEX_LABEL, IV_RANK_MIN_DAYS, oiChangeLine, UNUSUAL_STRIKE } from "@/lib/options-card";
import { behindLine } from "@/lib/tabs2-a";
import { applyFilters, CLUSTER_TEST, EXCLUSION_WORDS, PAID_TAPES, RANKING_NOTE, SIDE_NOTE, UNUSUAL_RULE, type Filters, type UnusualRow } from "@/lib/options-unusual";
import { CARD_TESTS, TEST_IDS } from "@/lib/options-tests";
import { fmtSigned as signedNum, fmtSignedPct as signedPctText, fmtUsd } from "@/components/ui/format";
import { allBlank } from "@/lib/table-columns";
import { Plain } from "@/components/plain/plain";
import { Term } from "@/components/plain/term";
import { plainOptionPrint } from "@/lib/plain/say";
import { decodePrefs, encodePrefs, whyParts, AFTER_SESSIONS, type FeedPrefs } from "@/lib/options-explorer";
import { loadUnusualAfter, type PastView } from "@/lib/options-explorer.functions";
import { sharedPageRead } from "@/lib/shared-read";
import { loadCryptoOptionsMarket, loadOptionsCard, loadUnusualOptions, type StockCardView, type TestsTally, type UnusualView } from "@/lib/options-unusual.functions";

const UNTESTED = "Untested — shown as context, not used in any score.";
const ok = (x: number | null | undefined): x is number => typeof x === "number" && Number.isFinite(x);
const whole = (x: number | null | undefined) => (ok(x) ? Math.round(x).toLocaleString("en-US") : "–");
const pct = (x: number | null | undefined, d = 1) => (ok(x) ? `${(x * 100).toFixed(d)}%` : "–");
// Signed figures: true minus, no sign on a figure that rounds to zero (format.ts).
const signedPct = (x: number | null | undefined, d = 2) => signedPctText(x, d);
const ratio = (x: number | null | undefined, d = 2) => (ok(x) ? x.toFixed(d) : "–");
const moneyBody = (a: number) => (a >= 1e9 ? `$${(a / 1e9).toFixed(2)}B` : a >= 1e6 ? `$${(a / 1e6).toFixed(2)}M` : a >= 1e3 ? `$${Math.round(a / 1e3)}k` : `$${Math.round(a)}`);
// The minus goes before the dollar sign ("−$350.00M", not "$-350.00M").
const money = (x: number | null | undefined) => (!ok(x) ? "–" : `${x < 0 && moneyBody(-x) !== "$0" ? "−" : ""}${moneyBody(Math.abs(x))}`);
/** Short dollars for the gamma axis: "−$350M", "$1.4B". */
const axisMoney = (x: number) => fmtUsd(x);
/** A signed whole count: "+1,200", "−300", "0". */
const signedWhole = (x: number) => signedNum(x, 0).replace(/\d+/, (d) => Number(d).toLocaleString("en-US"));
const price = (x: number | null | undefined) => (ok(x) ? `$${x >= 100 ? x.toFixed(2) : x >= 1 ? x.toFixed(2) : x.toFixed(4)}` : "–");
const strike = (x: number) => `$${Number.isInteger(x) ? x.toFixed(0) : x.toFixed(2)}`;
const day = (iso: string | null | undefined) => {
  const t = iso ? Date.parse(`${iso.slice(0, 10)}T12:00:00Z`) : NaN;
  return Number.isFinite(t) ? new Date(t).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" }) : "–";
};
const when = (iso: string | null | undefined) => {
  const t = iso ? Date.parse(iso) : NaN;
  return Number.isFinite(t) ? nyTime(t) : "–";
};
const contractText = (r: Pick<UnusualRow, "strike" | "type" | "expiry">) => `${strike(r.strike)} ${r.type === "C" ? "call" : "put"} ${day(r.expiry)}`;
const verdictTone = (v: string | undefined) => (v === "PASS" ? "up" : v === "NO EDGE" ? "down" : "muted");

function SideCell({ r }: { r: UnusualRow }) {
  const quote = `Last ${price(r.last)}, bid ${price(r.bid)}, ask ${price(r.ask)}. ${SIDE_NOTE}`;
  if (r.side === "bought") return <Pill tone="up" title={quote}><Term id="side-hint">Bought (a guess)</Term></Pill>;
  if (r.side === "sold") return <Pill tone="down" title={quote}><Term id="side-hint">Sold (a guess)</Term></Pill>;
  return <span className="text-xs text-muted" title={quote}>Unknown</span>;
}

function partsTitle(r: UnusualRow): string {
  const p = r.parts;
  return [
    `Unusual score ${r.score} of 100. ${RANKING_NOTE}`,
    `Volume / open interest ${ratio(r.volOi, 1)} → ${p.volOi.toFixed(2)}`,
    `Day volume vs its own ${UNUSUAL_RULE.ownAvgMinDays}+ day mean ${whole(r.ownMean)} → ${p.ownAvg.toFixed(2)}${r.ownMean == null ? " (not enough history yet)" : ""}; same strike, all expiries: ${whole(r.strikeMean)}`,
    `Premium ${money(r.premium)} → ${p.premium.toFixed(2)}`,
    `${r.dte} days to expiry → ${p.shortDated.toFixed(2)}`,
    `${ok(r.otm) ? (r.otm > 0 ? `${pct(r.otm)} out of the money` : `${pct(-r.otm)} in the money`) : "–"} → ${p.otm.toFixed(2)}`,
    `${pct(r.share)} of the stock's option volume today → ${p.share.toFixed(2)}`,
    `Side hint ${r.side} → ${p.side.toFixed(2)}`,
    UNTESTED,
  ].join("\n");
}

function Chips({ r, chips }: { r: UnusualRow; chips: string[] }) {
  return (
    <span className="flex flex-wrap gap-1">
      {r.lateDay && <Pill tone="accent" title="The print window began after 2 pm and ended after 3 pm New York time (late-day activity; Nasdaq's figures are delayed).">Late day</Pill>}
      {r.earningsBefore === true && <Pill tone="accent" title={`Next earnings ${day(r.earningsDate)}, before this expiry.`}>Earnings before expiry</Pill>}
      {r.openInterest != null && r.dayVolume > r.openInterest && <Pill tone="muted" title="Today's volume is above yesterday's open interest: some of it must be new positions (opening).">Opening likely</Pill>}
      {chips.map((c) => (
        <Pill key={c} tone="muted" title={`${c}: from the site's own stored lists (store only). ${UNTESTED}`}>
          {c}
        </Pill>
      ))}
    </span>
  );
}

const PREMIUMS = [
  { v: 0, label: "Any premium" },
  { v: 100_000, label: "$100k+" },
  { v: 1_000_000, label: "$1M+" },
];
const EXPIRIES = [
  { v: null, label: "Any expiry" },
  { v: 7, label: "≤ 7 days" },
  { v: 30, label: "≤ 30 days" },
];

const PART_WORDS: Record<keyof UnusualRow["parts"], string> = {
  volOi: "Volume against open interest",
  ownAvg: "Volume against the contract's own average",
  premium: "Estimated premium",
  shortDated: "Short-dated",
  otm: "Out of the money",
  share: "Share of the stock's option volume",
  side: "Side hint",
};

/** The "why unusual" breakdown: each part's points out of the score, largest first. */
function WhyRow({ r }: { r: UnusualRow }) {
  const parts = whyParts(r, UNUSUAL_RULE.weights);
  return (
    <div className="grid gap-1 py-2 text-xs sm:grid-cols-2">
      {parts.map((p) => (
        <div key={p.part} className="flex items-center gap-2">
          <span className="w-56 shrink-0 text-muted">{PART_WORDS[p.part]}</span>
          <span className="h-2 flex-1 rounded bg-surface-2" aria-hidden>
            <span className="block h-2 rounded bg-primary" style={{ width: `${Math.round(p.value * 100)}%` }} />
          </span>
          <span className="w-28 shrink-0 text-right font-mono" title={`part ${p.value.toFixed(2)} x weight ${p.weight}`}>
            {p.points.toFixed(1)} of {Math.round(p.weight * 100)} pts
          </span>
        </div>
      ))}
      <p className="text-muted sm:col-span-2">
        Score {r.score.toFixed(1)} of 100 = the sum of the points. {RANKING_NOTE} <UntestedChip />
      </p>
    </div>
  );
}

/** One print as the three-part plain line. `readAt` is when the list was last read; a day or more old and the row says stale. */
const plainOfPrint = (r: UnusualRow, readAt: string | null | undefined, nowMs: number) => {
  const at = readAt ? Date.parse(readAt) : NaN;
  const staleDays = Number.isFinite(at) ? Math.floor((nowMs - at) / 86_400_000) : null;
  return plainOptionPrint({ symbol: r.symbol, type: r.type, strike: r.strike, expiry: r.expiry, at: r.to, dte: r.dte, premium: r.premium, spot: ok(r.spot) ? r.spot : null, volOi: r.volOi, dayVolume: r.dayVolume, ownMean: ok(r.ownMean) && r.ownMean > 0 ? r.ownMean : null, side: r.side, staleDays: staleDays != null && staleDays >= 1 ? staleDays : null, nowMs });
};

function UnusualTable({ rows, view, live, sortBy, fresh, onName, readAt, lead = false }: { rows: UnusualRow[]; view: UnusualView; live: ReadonlyMap<string, number>; sortBy: "time" | "score"; fresh?: string | null; onName?: (symbol: string) => void; readAt?: string | null; /** Draw the first row read out in plain words above the table (Simple). */ lead?: boolean }) {
  const [nowMs] = useState(() => Date.now());
  const sorted = useMemo(() => [...rows].sort((a, b) => (sortBy === "time" ? b.to.localeCompare(a.to) || b.score - a.score : b.score - a.score || b.premium - a.premium)), [rows, sortBy]);
  const [open, setOpen] = useState<string | null>(null);
  // "vs own avg" needs UNUSUAL_RULE.ownAvgMinDays stored days of a contract's volume; until any shown row has them the column is left out with a line.
  const noOwnAvg = allBlank(sorted.slice(0, 150), (r) => (ok(r.ownMean) && r.ownMean > 0 ? r.ownMean : null));
  const cols = noOwnAvg ? 12 : 13;
  if (!sorted.length) return <p className="mt-2 text-sm text-muted">No print passes these filters.</p>;
  return (
    <div className="mt-2 overflow-x-auto">
      {lead && (
        <div className="simple-only mb-2 rounded-md border border-border bg-surface px-3 py-2" data-testid="unusual-plain">
          <p className="mb-1 text-xs text-muted">How to read a row, using the first one. Click any row for the same reading of that trade.</p>
          <Plain line={plainOfPrint(sorted[0], readAt, nowMs)} terms={["put", "call", "open-interest"]} />
        </div>
      )}
      {/* tabs40: on a phone each print is a card (stock, contract, money paid, side, when), the first ten with "Show all";
          the 13-column table scrolled both ways inside its box there (live check 51549368103: 154 of 418 controls under 44 px). */}
      <div className="sm:hidden" data-phone-cards="unusual">
        <PhoneList first={10} total={Math.min(sorted.length, 150)} noun="prints" className="space-y-2">
          {sorted.slice(0, 150).map((r) => {
            const key = `${r.id}${r.to}`;
            const isNew = fresh != null && r.to > fresh;
            return (
              <li key={key} className={`rounded-lg border border-border p-2 text-sm ${isNew ? "bg-primary/10" : ""}`}>
                <div className="flex items-center justify-between gap-2">
                  <button type="button" className="min-h-11 text-left font-mono font-semibold" title={`Only ${r.symbol}'s prints`} onClick={() => onName?.(r.symbol)}>
                    {r.symbol}
                    {view.names[r.symbol] && <span className="ml-1 font-sans text-xs font-normal text-muted">{view.names[r.symbol].length > 20 ? `${view.names[r.symbol].slice(0, 20)}…` : view.names[r.symbol]}</span>}
                  </button>
                  <span className="text-right font-mono" title="Contracts x mid (or last) price x 100: an estimate, not traded value">{money(r.premium)}</span>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
                  <span>{contractText(r)}</span>
                  <span className={`text-xs ${r.side === "bought" ? "text-up" : r.side === "sold" ? "text-down" : "text-muted"}`} title={SIDE_NOTE}>{r.side === "bought" ? "Bought (a guess)" : r.side === "sold" ? "Sold (a guess)" : "Side unknown"}</span>
                </div>
                <p className="mt-1 text-xs text-muted">
                  {isNew && <span className="mr-1 font-semibold text-primary">new</span>}
                  {r.from ? `${when(r.from)}–` : "open–"}
                  {when(r.to)}
                  <span className="detail-only">; {r.dte} days left; volume {ratio(r.volOi, 1)}x already open; rank score {r.score.toFixed(1)}</span>
                </p>
              </li>
            );
          })}
        </PhoneList>
      </div>
      {/* tabs39: up to 150 prints: the table scrolls in its own box (75% of the screen) with its header kept in view. */}
      <div className="hidden max-h-[75vh] overflow-auto sm:block" tabIndex={0} aria-label="Unusual options, scrolls">
      <table className="unusual-table w-full text-left text-sm">
        <thead className="sticky top-0 z-10 bg-surface text-xs text-muted">
          <tr>
            <th className="py-1 pr-2 font-normal" title="The time between two reads of the option prices, New York time; a stretch from the open has no start">When (New York time)</th>
            <th className="py-1 pr-2 font-normal">Stock</th>
            <th className="detail-only py-1 pr-2 text-right font-normal" title="Live price from the shared stream; the price at read time beneath">Price</th>
            <th className="py-1 pr-2 font-normal">Contract</th>
            <th className="detail-only py-1 pr-2 text-right font-normal" title="Contracts added in the window"><Term id="print">Trade size (contracts)</Term></th>
            <th className="py-1 pr-2 text-right font-normal" title="Contracts x mid (or last) price x 100: an estimate, not traded value"><Term id="premium">Money paid (est.)</Term></th>
            <th className="detail-only py-1 pr-2 text-right font-normal" title="Today's volume divided by the contracts already open"><Term id="open-interest">Volume ÷ already open</Term></th>
            {!noOwnAvg && <th className="detail-only py-1 pr-2 text-right font-normal" title="Today's volume over the contract's own mean daily volume">vs its usual day</th>}
            <th className="detail-only py-1 pr-2 text-right font-normal" title="Calendar days until the option runs out">Days left</th>
            <th className="detail-only py-1 pr-2 text-right font-normal" title="How far the stock must still move to reach the strike price; ITM means it is already past it"><Term id="otm">Move still needed</Term></th>
            <th className="py-1 pr-2 font-normal">Side</th>
            <th className="detail-only py-1 pr-2 text-right font-normal" title={`${RANKING_NOTE} Click a row for why.`}>Rank score (of 100)</th>
            <th className="detail-only py-1 pr-2 font-normal">Also on</th>
          </tr>
        </thead>
        <tbody>
          {sorted.slice(0, 150).map((r, ri) => {
            const key = `${r.id}${r.to}`;
            const isNew = fresh != null && r.to > fresh;
            return (
              <Fragment key={key}>
                <tr className={`cursor-pointer border-t border-border align-top hover:bg-surface-2 ${isNew ? "bg-primary/10" : ""}`} onClick={() => setOpen((o) => (o === key ? null : key))} aria-expanded={open === key} tabIndex={ri === 0 ? 0 : -1}>
                  <td className="py-1 pr-2 text-xs text-muted">
                    {isNew && <span className="mr-1 font-semibold text-primary">new</span>}
                    {r.from ? `${when(r.from)}–` : "open–"}
                    {when(r.to)}
                  </td>
                  <td className="py-1 pr-2">
                    <button
                      type="button"
                      className="font-mono font-semibold hover:underline"
                      title={`Only ${r.symbol}'s prints`}
                      onClick={(e) => {
                        e.stopPropagation();
                        onName?.(r.symbol);
                      }}
                    >
                      {r.symbol}
                    </button>
                    {view.names[r.symbol] && <span className="ml-1 text-xs text-muted">{view.names[r.symbol].length > 20 ? `${view.names[r.symbol].slice(0, 20)}…` : view.names[r.symbol]}</span>}
                  </td>
                  <td className="detail-only py-1 pr-2 text-right font-mono">
                    {price(live.get(r.symbol) ?? null)}
                    <div className="text-[11px] text-muted">{price(r.spot)} at read</div>
                  </td>
                  <td className="py-1 pr-2 whitespace-nowrap">{contractText(r)}</td>
                  <td className="detail-only py-1 pr-2 text-right font-mono">{whole(r.print)}</td>
                  <td className="py-1 pr-2 text-right font-mono">{money(r.premium)}</td>
                  <td className="detail-only py-1 pr-2 text-right font-mono">{ratio(r.volOi, 1)}</td>
                  {!noOwnAvg && <td className="detail-only py-1 pr-2 text-right font-mono">{ok(r.ownMean) && r.ownMean > 0 ? `${(r.dayVolume / r.ownMean).toFixed(1)}x` : "–"}</td>}
                  <td className="detail-only py-1 pr-2 text-right font-mono">{r.dte}</td>
                  <td className="detail-only py-1 pr-2 text-right font-mono">{ok(r.otm) ? (r.otm >= 0 ? pct(r.otm, 0) : `ITM ${pct(-r.otm, 0)}`) : "–"}</td>
                  <td className="py-1 pr-2">
                    <SideCell r={r} />
                  </td>
                  <td className="detail-only py-1 pr-2 text-right font-mono" title={partsTitle(r)}>
                    {r.score.toFixed(1)} <span className="text-muted">{open === key ? "▴" : "▾"}</span>
                  </td>
                  <td className="detail-only py-1 pr-2">
                    {r.excluded ? (
                      <Pill tone="muted" title={r.why ?? ""}>
                        {EXCLUSION_WORDS[r.excluded]}
                      </Pill>
                    ) : (
                      <Chips r={r} chips={view.chips[r.symbol] ?? []} />
                    )}
                  </td>
                </tr>
                {open === key && (
                  <tr className="border-t border-border/50 bg-bg">
                    <td colSpan={cols} className="px-2">
                      <Plain line={plainOfPrint(r, readAt, nowMs)} compact className="py-2" terms={["put", "call", "open-interest"]} />
                      <p className="simple-only pb-2 text-xs text-muted">Why it ranks where it does is in Detailed.</p>
                      <div className="detail-only"><WhyRow r={r} /></div>
                    </td>
                  </tr>
                )}
              </Fragment>
            );
          })}
        </tbody>
      </table>
      </div>
      {noOwnAvg && <p className="mt-1 text-xs text-muted">"vs own avg" (today's volume against the contract's own daily average) is left out: it needs {UNUSUAL_RULE.ownAvgMinDays} stored days of each contract's volume, and none of these contracts has them yet.</p>}
    </div>
  );
}

const PREFS_KEY = "pd-unusual-filters";
/** How often the tape asks the server again while it is on screen and the tab is visible. */
const TAPE_MS = 60_000;

/** The Options tab's lead: unusual option prints from free data, ranked, with filters, clusters and exclusions. */
export function UnusualOptions() {
  const fetchView = useServerFn(loadUnusualOptions);
  // tabs24: the BTC and ETH cards' Deribit read starts with the page, beside the prints, instead of after them (it was
  // the Options tab's last read: about 3.4 s on Unusual and 7.1 s on Everything, live check after tabs23).
  const fetchCrypto = useServerFn(loadCryptoOptionsMarket);
  useEffect(() => {
    void cryptoOnce(fetchCrypto);
  }, [fetchCrypto]);
  const [view, setView] = useState<UnusualView | null | undefined>(undefined);
  const [prefs, setPrefs] = useState<FeedPrefs>({ type: "both", minPremium: 0, maxDte: null });
  const [loadedAt, setLoadedAt] = useState<number | null>(null);
  const [fresh, setFresh] = useState<string | null>(null);
  const newest = useRef<string | null>(null);
  const [showPrev, setShowPrev] = useState(false);
  // tabs2 A: on a phone the nine filter controls wait behind one button, so the first trade is on the first screens.
  const [filtersOpen, setFiltersOpen] = useState(false);
  const ready = useRef(false);
  const f: Filters = prefs;
  const sortBy = prefs.sort ?? "time";
  const setF = (fn: (x: FeedPrefs) => FeedPrefs) => setPrefs(fn);
  const setSortBy = (v: "time" | "score") => setPrefs((x) => ({ ...x, sort: v }));

  // Sticky filters: the address (?uf=) first, then this browser's last choice.
  useEffect(() => {
    try {
      const fromUrl = new URLSearchParams(window.location.search).get("uf");
      const kept = fromUrl ?? window.localStorage.getItem(PREFS_KEY);
      if (kept) setPrefs(decodePrefs(kept));
    } catch {
      /* storage off */
    }
    ready.current = true;
  }, []);
  useEffect(() => {
    if (!ready.current) return;
    try {
      const enc = encodePrefs(prefs);
      window.localStorage.setItem(PREFS_KEY, enc);
      const u = new URL(window.location.href);
      if (u.searchParams.get("tab") === "options") {
        if (enc) u.searchParams.set("uf", enc);
        else u.searchParams.delete("uf");
        window.history.replaceState(window.history.state, "", u.toString());
      }
    } catch {
      /* storage off */
    }
  }, [prefs]);

  // The tape: asks again every minute while the page is visible; prints newer than the last load are marked "new".
  useEffect(() => {
    let alive = true;
    let timer = 0;
    const load = async () => {
      if (typeof document !== "undefined" && document.visibilityState === "hidden") {
        timer = window.setTimeout(load, TAPE_MS);
        return;
      }
      try {
        const v = await fetchView();
        if (!alive) return;
        const top = v?.today?.rows.reduce<string | null>((m, r) => (m == null || r.to > m ? r.to : m), null) ?? null;
        setFresh(newest.current != null && top != null && top > newest.current ? newest.current : (cur) => cur);
        if (top != null) newest.current = top;
        setView(v);
        setLoadedAt(Date.now());
      } catch {
        if (alive) setView((cur) => cur ?? null);
      }
      if (alive) timer = window.setTimeout(load, TAPE_MS);
    };
    void load();
    const onVisible = () => {
      if (document.visibilityState === "visible") {
        window.clearTimeout(timer);
        void load();
      }
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      alive = false;
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [fetchView]);
  const agg = showPrev ? (view?.previous ?? null) : (view?.today ?? null);
  const byName = (rs: UnusualRow[]) => (prefs.symbol ? rs.filter((r) => r.symbol === prefs.symbol) : rs);
  const rows = useMemo(() => (agg ? byName(applyFilters(agg.rows, f, view?.sectors ?? {})) : []), [agg, f, view?.sectors, prefs.symbol]); // eslint-disable-line react-hooks/exhaustive-deps
  const excluded = useMemo(() => (agg ? byName(applyFilters(agg.excluded, { ...f, showExcluded: true }, view?.sectors ?? {})) : []), [agg, f, view?.sectors, prefs.symbol]); // eslint-disable-line react-hooks/exhaustive-deps
  const symbols = useMemo(() => [...new Set(rows.slice(0, 60).map((r) => r.symbol))], [rows]);
  const live = useLivePrices(symbols, []);
  const livePrices = useMemo(() => new Map([...live.prices].map(([s, p]) => [s, p.price])), [live.prices]);
  const sectors = useMemo(() => [...new Set(Object.values(view?.sectors ?? {}))].filter(Boolean).sort(), [view?.sectors]);
  const cov = view?.coverage;
  const covToday = cov?.days[cov.days.length - 1];
  const toggle = (k: keyof Filters) => setF((x) => ({ ...x, [k]: !x[k] }));
  const nameCluster = prefs.symbol ? (view?.clusters ?? []).filter((c) => c.symbol === prefs.symbol) : [];
  const openExplorer = (s: string) => {
    window.dispatchEvent(new CustomEvent("pd-options-explorer", { detail: s }));
    document.getElementById("options-explorer")?.scrollIntoView({ behavior: "smooth", block: "start" });
  };
  const Check = ({ k, label, title }: { k: keyof Filters; label: string; title: string }) => (
    <label className="inline-flex min-h-9 items-center gap-1 text-xs" title={title}>
      <input type="checkbox" checked={!!f[k]} onChange={() => toggle(k)} /> {label}
    </label>
  );
  return (
    <section className="mb-4 rounded-xl border border-border bg-surface p-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-lg font-semibold">Unusual options</h2>
        {agg && (
          <span className="text-xs text-muted">
            {day(agg.day)}: {whole(agg.rows.length)} prints ranked, {whole(agg.excluded.length)} set aside, {whole(agg.symbols)} stocks · newest stored <ReadAt at={agg.at} every="30 minutes" />
            {loadedAt != null && <> · page checked {nyTime(loadedAt)}, again every minute while open</>}
          </span>
        )}
        {view === undefined && <span aria-hidden="true" className="invisible text-xs" data-chip-hold="">{"000 ".repeat(33)}</span>}
      </div>
      {/* Round 2 (2026-12-07): how far to trust it and how to use the list stay in view; the method folds, word for word. */}
      <p className="prose-width mt-1 text-sm text-muted">{UNTESTED} Newest first; click a row for why it ranks where it does, a stock for only its prints.</p>
      <Fold summary="How prints are picked and ranked" hint="snapshots, size floor, rank, side hint" className="mt-2" inset>
        <p className="text-xs text-muted">
          Prints are the contracts a chain ADDED between two snapshots (hot names every 75 minutes in market hours, every listed stock in turn); at least {UNUSUAL_RULE.minPrint} contracts and {money(UNUSUAL_RULE.minPremium)} estimated premium. {RANKING_NOTE} {SIDE_NOTE}
        </p>
      </Fold>
      {view === undefined && <Skeleton rows={8} label="Reading the prints" className="mt-2 min-h-[100dvh]" />}
      {view === null && <ErrorState className="mt-2" title="The unusual options view did not load." />}
      {/* tabs2 A: a list a closed session has passed by says so first, across the card, not in small text under it. tabs25: right above the
          list, where the loading rows were, so it no longer moves the page when it lands (0.10 wide, live check 50757580229). */}
      {(() => {
        const nowMs = loadedAt;
        const behind = agg && !showPrev && nowMs != null ? behindLine(agg.day, nowMs, "list of unusual trades") : null;
        return behind ? (
          <p role="status" className="mt-2 rounded-md border border-down/50 bg-down/10 px-3 py-2 text-sm text-fg">
            {behind}
          </p>
        ) : null;
      })()}
      {view && !view.today && !view.previous && <EmptyState className="mt-2" title="Nothing stored yet" reason="The options flow step stores prints as it reads chains (from the next collector pass)." />}
      {view && (view.today || view.previous) && (
        <>
          {agg && !showPrev && <TabLead className="mt-3" text={optionsLead(view.clusters, agg.rows, day(agg.day))} />}
          <button type="button" className="mt-3 min-h-11 rounded-md border border-border px-3 text-sm sm:hidden" aria-expanded={filtersOpen} aria-controls="unusual-filters" onClick={() => setFiltersOpen((x) => !x)}>
            {filtersOpen ? "Hide filters and order" : "Filters and order"}
          </button>
          <div id="unusual-filters" className={`mt-3 ${filtersOpen ? "flex" : "hidden sm:flex"} flex-wrap items-center gap-2 text-xs`}>
            <select className="min-h-9 rounded border border-border bg-bg px-1 py-0.5" value={f.type} onChange={(e) => setF((x) => ({ ...x, type: e.target.value as Filters["type"] }))} aria-label="Calls or puts">
              <option value="both">Calls and puts</option>
              <option value="C">Calls</option>
              <option value="P">Puts</option>
            </select>
            <select className="min-h-9 rounded border border-border bg-bg px-1 py-0.5" value={String(f.minPremium ?? 0)} onChange={(e) => setF((x) => ({ ...x, minPremium: Number(e.target.value) }))} aria-label="Minimum premium">
              {PREMIUMS.map((p) => (
                <option key={p.v} value={p.v}>
                  {p.label}
                </option>
              ))}
            </select>
            <select className="min-h-9 rounded border border-border bg-bg px-1 py-0.5" value={String(f.maxDte ?? "")} onChange={(e) => setF((x) => ({ ...x, maxDte: e.target.value ? Number(e.target.value) : null }))} aria-label="Days to expiry">
              {EXPIRIES.map((p) => (
                <option key={String(p.v)} value={p.v ?? ""}>
                  {p.label}
                </option>
              ))}
            </select>
            <select className="min-h-9 rounded border border-border bg-bg px-1 py-0.5" value={f.sector ?? ""} onChange={(e) => setF((x) => ({ ...x, sector: e.target.value || null }))} aria-label="Sector">
              <option value="">Every sector</option>
              {sectors.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
            <Check k="otmOnly" label="Out of the money" title="Calls above the price, puts below it" />
            <Check k="opening" label="Opening (vol > OI)" title="Today's volume above yesterday's open interest" />
            <Check k="boughtOnly" label="Bought-side hint" title={SIDE_NOTE} />
            <Check k="under10" label="Under $10" title="Stock price under $10 at read" />
            <Check k="beforeEarnings" label="Earnings before expiry" title="The stock's next earnings date (catalysts row) falls before the contract's expiry" />
            {prefs.symbol && (
              <button type="button" className="min-h-9 rounded border border-primary px-2 text-primary" onClick={() => setF((x) => ({ ...x, symbol: null }))} title="Show every stock again">
                Only {prefs.symbol} ✕
              </button>
            )}
            <span className="ml-auto flex items-center gap-2">
              <select className="min-h-9 rounded border border-border bg-bg px-1 py-0.5" value={sortBy} onChange={(e) => setSortBy(e.target.value as "time" | "score")} aria-label="Sort">
                <option value="time">Newest first</option>
                <option value="score">Rank score</option>
              </select>
              {view.previous && (
                <button type="button" className="min-h-9 rounded border border-border px-2 py-0.5" onClick={() => setShowPrev((x) => !x)}>
                  {showPrev ? "Show today" : `Show ${day(view.previous.day)}`}
                </button>
              )}
            </span>
          </div>
          {!showPrev && view.clusters.length > 0 && (
            <div className="mt-3">
              <p className="text-xs text-muted">Clusters: one stock with several unusual prints the same day on one side (excluded prints left out). "Repeated buying" = {UNUSUAL_RULE.repeated}+ bought-side hints. Click one to see only that stock.</p>
              <div className="mt-1 flex flex-wrap gap-1">
                {view.clusters.slice(0, 16).map((c) => (
                  <button key={`${c.symbol}${c.direction}`} type="button" className="min-h-9" onClick={() => setF((x) => ({ ...x, symbol: x.symbol === c.symbol && x.type === (c.direction === "calls" ? "C" : "P") ? null : c.symbol, type: x.symbol === c.symbol && x.type === (c.direction === "calls" ? "C" : "P") ? "both" : c.direction === "calls" ? "C" : "P" }))}>
                    <Pill tone={c.direction === "calls" ? "up" : "down"} title={`${c.rows} prints, ${c.bought} bought-side hints, ${whole(c.contracts)} contracts, ${money(c.premium)} est. premium; cluster rank ${c.score} (sum of its top three scores). ${UNTESTED}`}>
                      {c.symbol} {c.direction}
                      {c.repeated ? " · repeated buying" : ""}
                      {c.lateDay ? " · late day" : ""}
                    </Pill>
                  </button>
                ))}
              </div>
            </div>
          )}
          {prefs.symbol && (
            <div className="mt-3 rounded-lg border border-border p-3 text-xs">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <p className="text-sm font-semibold">
                  {prefs.symbol}
                  {view.names[prefs.symbol] ? <span className="ml-1 font-normal text-muted">{view.names[prefs.symbol]}</span> : null}
                </p>
                <button type="button" className="min-h-9 rounded border border-border px-2 hover:bg-surface-2" onClick={() => openExplorer(prefs.symbol!)}>
                  Open its chain in the explorer
                </button>
              </div>
              {nameCluster.length ? (
                <ul className="mt-1 space-y-0.5">
                  {nameCluster.map((c) => (
                    <li key={c.direction}>
                      {c.direction}: {c.rows} prints ({c.bought} bought-side hints), {whole(c.contracts)} contracts, {money(c.premium)} est. premium, cluster rank {c.score}
                      {c.repeated ? ", repeated buying" : ""}
                      {c.lateDay ? ", late day" : ""}.
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="mt-1 text-muted">No cluster for {prefs.symbol} {showPrev ? "on this day" : "today"}; its single prints are below.</p>
              )}
              <p className="mt-1 text-muted">{(view.chips[prefs.symbol] ?? []).join(" · ") || "No other list on the site names this stock now."}</p>
            </div>
          )}
          <UnusualTable rows={rows} view={view} live={livePrices} sortBy={sortBy} fresh={showPrev ? null : fresh} onName={(s) => setF((x) => ({ ...x, symbol: s }))} readAt={agg?.at ?? null} lead />
          <Fold summary={`Set aside (${excluded.length})`} hint="likely spreads, closes, rolls, dividend plays — shown, not hidden" className="mt-3" inset>
            <p className="text-xs text-muted">Each line says why it was set aside; hover the label. These are left out of the ranking and the clusters, not deleted.</p>
            <UnusualTable rows={excluded} view={view} live={livePrices} sortBy="score" onName={(s) => setF((x) => ({ ...x, symbol: s }))} readAt={agg?.at ?? null} />
          </Fold>
          <AfterFold prefs={prefs} />
        </>
      )}
      {view && (
        <p className="mt-3 text-xs text-muted">
          Coverage: {covToday ? `${whole(covToday.read)} stocks' chains read on ${day(covToday.day)} (${whole(covToday.hot)} hot-name snapshots)` : "nothing read yet"} of {whole(cov?.universe)} on the site's list with listed options.{" "}
          {cov && cov.days.length > 1 ? `Earlier days: ${cov.days.slice(-6, -1).map((d) => `${day(d.day)} ${whole(d.read)}`).join(", ")}.` : ""}
        </p>
      )}
      {view && <IndexStrip view={view} />}
      {view && <TestsFold tally={view.tally} />}
    </section>
  );
}

/** Earlier days' top prints with the stock's raw move 1, 5 and 20 sessions after the print day. Loads when opened. */
function AfterFold({ prefs }: { prefs: FeedPrefs }) {
  const fetchPast = useServerFn(loadUnusualAfter);
  const [open, setOpen] = useState(false);
  const [past, setPast] = useState<PastView | null | undefined>(undefined);
  useEffect(() => {
    if (!open || past !== undefined) return;
    let alive = true;
    fetchPast()
      .then((v) => alive && setPast(v))
      .catch(() => alive && setPast(null));
    return () => {
      alive = false;
    };
  }, [open, past, fetchPast]);
  const rows = (past?.days ?? []).flatMap((d) => d.rows.map((r) => ({ ...r, day: d.day }))).filter((r) => (!prefs.symbol || r.s === prefs.symbol) && (!prefs.type || prefs.type === "both" || r.t === prefs.type) && (!prefs.boughtOnly || r.sd === "bought") && (!prefs.minPremium || r.pr >= prefs.minPremium));
  const move = (x: number | null) => (ok(x) ? <span className={x >= 0 ? "text-up" : "text-down"}>{signedPct(x, 1)}</span> : <span className="text-muted">–</span>);
  return (
    <Fold summary="What happened after" hint="earlier days' top prints and the stock's move 1, 5 and 20 sessions later" className="mt-3" inset open={open} onToggle={setOpen}>
      <div className="px-1 pb-2">
        <p className="text-xs text-muted">
          Raw outcome only: the stock's close N sessions after the print day against its close on the print day (stored daily closes{past?.closesThrough ? `, through ${day(past.closesThrough)}` : ""}). A dash means that many sessions have not passed yet or no close is stored. It says nothing about whether prints like these pay: that is what the registered clusters test (2026-12-07-unusual-clusters-forward) decides, under the tests below. Filters above apply. Top {80} prints a day by rank score, kept 40 days, from Dec 7, 2026.
        </p>
        {past === undefined && open && <p className="mt-2 text-sm text-muted">Reading…</p>}
        {past === null && <p className="mt-2 text-sm text-muted">Did not load.</p>}
        {past && !rows.length && <p className="mt-2 text-sm text-muted">{past.days.length ? "No earlier print passes these filters." : "Nothing archived yet: a day's prints are copied here after that day ends (the first is Dec 7, 2026)."}</p>}
        {rows.length > 0 && (
          <div className="mt-2 overflow-x-auto">
            <table className="w-full min-w-[640px] text-left text-sm">
              <thead className="text-xs text-muted">
                <tr>
                  <th className="py-1 pr-2 font-normal">Print day</th>
                  <th className="py-1 pr-2 font-normal">Stock</th>
                  <th className="py-1 pr-2 font-normal">Contract</th>
                  <th className="py-1 pr-2 text-right font-normal">Est. premium</th>
                  <th className="py-1 pr-2 font-normal">Side</th>
                  <th className="py-1 pr-2 text-right font-normal">Rank score</th>
                  {AFTER_SESSIONS.map((n) => (
                    <th key={n} className="py-1 pr-2 text-right font-normal">
                      +{n} session{n === 1 ? "" : "s"}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.slice(0, 200).map((r) => (
                  <tr key={`${r.day}${r.s}${r.t}${r.k}${r.e}${r.to}`} className="border-t border-border">
                    <td className="py-1 pr-2 text-xs">{day(r.day)}</td>
                    <td className="py-1 pr-2 font-mono font-semibold">{r.s}</td>
                    <td className="py-1 pr-2 whitespace-nowrap">{contractText({ strike: r.k, type: r.t, expiry: r.e })}</td>
                    <td className="py-1 pr-2 text-right font-mono">{money(r.pr)}</td>
                    <td className="py-1 pr-2 text-xs">{r.sd === "unknown" ? "Unknown" : `${r.sd === "bought" ? "Bought" : "Sold"} (hint)`}</td>
                    <td className="py-1 pr-2 text-right font-mono">{r.sc.toFixed(1)}</td>
                    {AFTER_SESSIONS.map((n) => (
                      <td key={n} className="py-1 pr-2 text-right font-mono">
                        {move(r.after[n])}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </Fold>
  );
}

/** SPY, QQQ and IWM from their own chains, and BTC and ETH options from Deribit. */
type CryptoOptions = Awaited<ReturnType<typeof loadCryptoOptionsMarket>>;
let cryptoRead: { at: number; p: Promise<CryptoOptions> } | null = null;
/** One Deribit read shared by the page and its strip, kept five minutes (tabs24). */
export function cryptoOnce(fetchCrypto: () => Promise<CryptoOptions>, now = Date.now()): Promise<CryptoOptions> {
  if (!cryptoRead || now - cryptoRead.at > 5 * 60_000) {
    const p = fetchCrypto();
    cryptoRead = { at: now, p };
    p.catch(() => {
      if (cryptoRead?.p === p) cryptoRead = null;
    });
  }
  return cryptoRead.p;
}

function IndexStrip({ view }: { view: UnusualView }) {
  const fetchCrypto = useServerFn(loadCryptoOptionsMarket);
  const [crypto, setCrypto] = useState<CryptoOptions | undefined>(undefined);
  useEffect(() => {
    let alive = true;
    cryptoOnce(fetchCrypto)
      .then((v) => alive && setCrypto(v))
      .catch(() => alive && setCrypto(null));
    return () => {
      alive = false;
    };
  }, [fetchCrypto]);
  return (
    <div className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-5">
      {view.index.map((x) => (
        <div key={x.symbol} className="rounded-lg border border-border p-2 text-xs" title={`${GEX_LABEL} ${GEX_ASSUMPTION}`}>
          <p className="font-mono font-semibold">{x.symbol}</p>
          <p>Put/call volume {ratio(x.pcVolume)} · OI {ratio(x.pcOi)}</p>
          <p>30-day IV {pct(x.iv30)}</p>
          <p>
            Dealer gamma (est.) {ok(x.gex) ? (x.gex >= 0 ? "positive" : "negative") : "–"}
            {ok(x.zeroGamma) ? `, flips near ${price(x.zeroGamma)}` : ""}
          </p>
          <p className="text-muted">Read {when(x.readAt)} ({day(x.day)} volumes)</p>
        </div>
      ))}
      {(crypto?.summary?.data ?? []).map((c) => {
        const dv = crypto?.dvol?.find((d) => d.coin === c.coin);
        return (
          <div key={c.coin} className="rounded-lg border border-border p-2 text-xs">
            <p className="font-mono font-semibold">{c.coin} options (Deribit)</p>
            <p>Put/call OI {ratio(c.pcOi)} · 24h volume {ratio(c.pcVolume)}</p>
            <p>25-delta skew {ok(c.skew25) ? signedNum(c.skew25 * 100, 1, " pts") : "–"} ({day(c.expiry)})</p>
            <p>DVOL {ok(dv?.dvol) ? dv!.dvol!.toFixed(1) : "–"}{ok(dv?.dvol30dAgo) ? ` (30 days ago ${dv!.dvol30dAgo!.toFixed(1)})` : ""}</p>
            <p className="text-muted">Read {when(crypto?.summary?.readAt)}</p>
          </div>
        );
      })}
      <p className="text-[11px] text-muted sm:col-span-2 lg:col-span-5">
        Market-wide OCC put/call and the VIX term structure are on the "Market sentiment gauges" panel of this tab (the same stored figures, not read twice). Each figure here: {UNTESTED} Dealer gamma: {GEX_LABEL}
      </p>
    </div>
  );
}

function TallyLine({ id, name, verdict, note }: { id: string; name: string; verdict: string | undefined; note: string | undefined }) {
  return (
    <li>
      <Pill tone={verdictTone(verdict)}>{verdict ?? "collecting"}</Pill> <span className="font-medium">{name}</span> <span className="text-muted">({id})</span>: {note ?? "Nothing graded yet."}
    </li>
  );
}

/** The round's five forward tests, written down before any outcome. */
export function TestsFold({ tally }: { tally: TestsTally | null }) {
  const c = tally?.clusters;
  return (
    <Fold summary="How this is tested" hint="five forward records, registered 2026-12-07 before any outcome" className="mt-3" inset>
      <div className="space-y-2 text-xs">
        <p>{PAID_TAPES}</p>
        <ul className="space-y-1">
          <TallyLine id={TEST_IDS.clusters} name={`Top ${CLUSTER_TEST.topN} bought-side call clusters a day vs SPY and the stock's own base rate (1, 5, 20 sessions; jumps both ways)`} verdict={c?.verdict} note={c ? `${c.note}${ok(c.mean) ? ` Mean 5-session excess over SPY ${signedPct(c.mean)} (t ${ratio(c.t)}), after a ${pct(CLUSTER_TEST.cost, 1)} cost ${signedPct(c.afterCost)}.` : ""}` : undefined} />
          <TallyLine id={TEST_IDS.ivRank} name={`IV rank extremes (≥ ${CARD_TESTS.ivHigh} vs ≤ ${CARD_TESTS.ivLow}) vs the next 20 sessions' return and realised vol`} verdict={tally?.ivRank.verdict} note={tally?.ivRank.note} />
          <TallyLine id={TEST_IDS.strikes} name={`Unusual OTM call strikes (volume > ${UNUSUAL_STRIKE.volOi}x OI and > ${UNUSUAL_STRIKE.minVolume}) vs the day's read stocks, 1/5/20 sessions and jumps`} verdict={tally?.strikes.verdict} note={tally?.strikes.note} />
          <TallyLine id={TEST_IDS.skew} name="25-delta skew falling most vs rising most, next 5 sessions" verdict={tally?.skew.verdict} note={tally?.skew.note} />
          <TallyLine id={TEST_IDS.gex} name="SPY/QQQ dealer gamma sign vs the next session's move against its implied move" verdict={tally?.gex.verdict} note={tally?.gex.note} />
        </ul>
        <p className="text-muted">Returns are measured from the close of the session after the reading; costs are shown where a trade would be implied. Not advice: no buy, sell or size is implied by any reading.</p>
      </div>
    </Fold>
  );
}

// ------------------------------------------------------------------ the per-stock card

function Reading({ name, value, detail, status }: { name: string; value: string; detail?: string; status: string }) {
  return (
    <div className="rounded-lg border border-border p-2">
      <p className="text-[11px] uppercase tracking-wider text-muted">{name}</p>
      <p className="mt-0.5 text-sm font-semibold">{value}</p>
      {detail && <p className="mt-0.5 text-xs">{detail}</p>}
      <p className="mt-0.5 text-[11px] text-muted">{status}</p>
    </div>
  );
}

function useStockCard(symbol: string): StockCardView | null | undefined {
  const fetchCard = useServerFn(loadOptionsCard);
  const [view, setView] = useState<StockCardView | null | undefined>(undefined);
  useEffect(() => {
    let alive = true;
    setView(undefined);
    sharedPageRead(`options-card:${symbol}`, () => fetchCard({ data: { symbol } }))
      .then((v) => alive && setView(v))
      .catch(() => alive && setView(null));
    return () => {
      alive = false;
    };
  }, [fetchCard, symbol]);
  return view;
}

/** The asset panel's options card: the chain readings, the gamma estimate by strike, and this stock's unusual trades. */
export function OptionsCardPanel({ symbol }: { symbol: string }) {
  const view = useStockCard(symbol);
  const s = view?.store ?? null;
  const c = s?.card ?? null;
  const t = view?.tally ?? null;
  const [showPrev, setShowPrev] = useState(false);
  const trades = (showPrev ? s?.prevRows : s?.rows) ?? [];
  return (
    <section className="mb-4 rounded-xl border border-border bg-surface p-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-lg font-semibold">Options card</h2>
        {s && (
          <span className="text-xs text-muted">
            Nasdaq chain, {day(s.day)} volumes · <ReadAt at={s.readAt} every="1 to 3 days (hot names hourly in market hours)" />
          </span>
        )}
      </div>
      <p className="mt-1 text-xs text-muted">Implied volatility and greeks are our own Black-Scholes estimates from the quoted mid (Nasdaq gives no IV); a stale or wide quote gives a poor estimate. <UntestedChip /></p>
      {view === undefined && <p className="mt-2 text-sm text-muted">Reading the card…</p>}
      {view === null && <p className="mt-2 text-sm text-muted">The options card did not load.</p>}
      {view?.note && <p className="mt-2 text-sm text-muted">{view.note}</p>}
      {c && s && (
        <>
          {view && view.chips.length > 0 && (
            <div className="mt-2 flex flex-wrap gap-1">
              {view.chips.map((x) => (
                <Pill key={x} tone="muted">
                  {x}
                </Pill>
              ))}
            </div>
          )}
          <div className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
            <Reading name="30-day implied vol" value={pct(c.iv30)} detail={`${c.ivCount} of ${c.contracts} contracts carry an estimate`} status={UNTESTED} />
            <Reading
              name="IV rank / percentile"
              value={c.ivRank.rank == null ? "Collecting" : `${Math.round(c.ivRank.rank * 100)} / ${Math.round((c.ivRank.pct ?? 0) * 100)}`}
              detail={c.ivRank.rank == null ? `${c.ivRank.days} of ${IV_RANK_MIN_DAYS} stored days so far (one per session read after the close)` : `Against ${c.ivRank.days} stored days: low ${pct(c.ivRank.low)}, high ${pct(c.ivRank.high)}`}
              status={`${TEST_IDS.ivRank}: ${t?.ivRank.verdict ?? "collecting"}`}
            />
            <Reading name="25-delta skew" value={c.skew ? signedNum(c.skew.skew * 100, 1, " pts") : "–"} detail={c.skew ? `Put ${pct(c.skew.put)} vs call ${pct(c.skew.call)}, ${day(c.skew.expiry)}${ok(c.skewChange) ? `; ${signedNum(c.skewChange * 100, 1, " pts")} since the last stored day` : ""}` : "Not enough quoted strikes"} status={`${TEST_IDS.skew}: ${t?.skew.verdict ?? "collecting"}`} />
            <Reading name="Term structure" value={c.term.shape === "–" ? "–" : c.term.shape} detail={c.term.front && c.term.next ? `${day(c.term.front.expiry)} ${pct(c.term.front.iv)} vs ${day(c.term.next.expiry)} ${pct(c.term.next.iv)} (ratio ${ratio(c.term.ratio)})` : undefined} status={UNTESTED} />
            <Reading name="Expected move, next expiry" value={c.moveNext ? `±${pct(c.moveNext.move)}` : "–"} detail={c.moveNext ? `To ${day(c.moveNext.expiry)} (${c.moveNext.dte} days), ATM straddle ≈ ±${price(c.moveNext.move * s.spot)}` : undefined} status={UNTESTED} />
            <Reading name="Expected move, through earnings" value={c.moveEarnings ? `±${pct(c.moveEarnings.move)}` : "–"} detail={c.moveEarnings ? `Earnings ${day(c.moveEarnings.earnings)}; straddle of the ${day(c.moveEarnings.expiry)} expiry` : "No earnings date stored inside the listed expiries"} status={UNTESTED} />
            <Reading name="Put/call" value={`Vol ${ratio(c.ratios.pcVolume)} · OI ${ratio(c.ratios.pcOi)}`} detail={`${whole(c.ratios.callVolume)} calls, ${whole(c.ratios.putVolume)} puts traded; OI ${whole(c.ratios.callOi)} / ${whole(c.ratios.putOi)}`} status={UNTESTED} />
            <Reading name="Max pain" value={c.maxPain ? strike(c.maxPain.strike) : "–"} detail={c.maxPain ? `${day(c.maxPain.expiry)} expiry` : undefined} status={UNTESTED} />
          </div>
          <div className="mt-3 grid gap-3 lg:grid-cols-2">
            <div className="min-w-0">
              <p className="text-sm font-medium">Gamma exposure by strike (estimate)</p>
              <p className="text-xs text-muted">
                {GEX_LABEL} {GEX_ASSUMPTION} Total {c.gex ? `${money(c.gex.total)} per 1% move (${c.gex.total >= 0 ? "positive: would dampen" : "negative: would amplify"})` : "–"}
                {ok(c.gex?.zeroGamma) ? `; zero-gamma level near ${price(c.gex!.zeroGamma)}` : ""}. {TEST_IDS.gex}: {t?.gex.verdict ?? "collecting"} (SPY and QQQ only).
              </p>
              {c.gex && c.gex.byStrike.length > 0 && (
                <div className="mt-1 h-40">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={c.gex.byStrike}>
                      <XAxis dataKey="strike" tick={{ fontSize: 10 }} />
                      <YAxis tick={{ fontSize: 10 }} tickFormatter={(v: number) => axisMoney(v)} width={56} />
                      <Tooltip formatter={(v: number) => money(v)} labelFormatter={(k: number) => `Strike ${strike(k)}`} />
                      <ReferenceLine x={c.gex.byStrike.reduce((a, b) => (Math.abs(b.strike - s.spot) < Math.abs(a.strike - s.spot) ? b : a)).strike} stroke="currentColor" strokeDasharray="3 3" />
                      <Bar dataKey="gex" fill="var(--color-primary)" />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              )}
            </div>
            <div className="min-w-0 text-xs">
              <p className="text-sm font-medium">Open interest</p>
              <p className="mt-1">Where it sits by expiry: {c.expiryShare.length ? c.expiryShare.map((e) => `${day(e.expiry)} ${pct(e.share, 0)}`).join(", ") : "–"}.</p>
              <p className="mt-1">
                {oiChangeLine(c, day, (o) => `${strike(o.strike)} calls ${signedWhole(o.calls)}, puts ${signedWhole(o.puts)}`)}
              </p>
              <p className="mt-1">
                Unusual strikes (volume over {UNUSUAL_STRIKE.volOi}x OI and over {UNUSUAL_STRIKE.minVolume}):{" "}
                {c.unusualStrikes.length ? c.unusualStrikes.map((u) => `${strike(u.strike)} ${u.type === "C" ? "call" : "put"} ${day(u.expiry)} (${whole(u.volume)} vs OI ${whole(u.openInterest)})`).join("; ") : "none"}. {TEST_IDS.strikes}: {t?.strikes.verdict ?? "collecting"}.
              </p>
            </div>
          </div>
          <div className="mt-3">
            <div className="flex items-baseline justify-between gap-2">
              <p className="text-sm font-medium">Unusual trades {showPrev ? `on ${day(s.prevDay)}` : "today"}</p>
              {s.prevDay && (
                <button type="button" className="rounded border border-border px-2 py-0.5 text-xs" onClick={() => setShowPrev((x) => !x)}>
                  {showPrev ? "Today" : `Show ${day(s.prevDay)}`}
                </button>
              )}
            </div>
            {trades.length ? (
              <ul className="mt-1 space-y-1 text-xs">
                {trades.slice(0, 12).map((r) => (
                  <li key={`${r.id}${r.to}`} className="flex flex-wrap items-center gap-2" title={partsTitle(r)}>
                    <span className="text-muted">{r.from ? `${when(r.from)}–` : "open–"}{when(r.to)}</span>
                    <span className="font-medium">{contractText(r)}</span>
                    <span className="font-mono">{whole(r.print)} · {money(r.premium)} · vol/OI {ratio(r.volOi, 1)}</span>
                    <SideCell r={r} />
                    <span className="font-mono">rank {r.score.toFixed(1)}</span>
                    {r.excluded ? <Pill tone="muted" title={r.why ?? ""}>{EXCLUSION_WORDS[r.excluded]}</Pill> : <Chips r={r} chips={[]} />}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-1 text-xs text-muted">No print of {UNUSUAL_RULE.minPrint}+ contracts and {money(UNUSUAL_RULE.minPremium)}+ in the reads so far.</p>
            )}
            <p className="mt-1 text-[11px] text-muted">{RANKING_NOTE} {SIDE_NOTE}</p>
          </div>
        </>
      )}
    </section>
  );
}

/** The Sentiment card's options factor gains these chain readings, each with its own test status. */
export function OptionsChainReadings({ symbol }: { symbol: string }) {
  const view = useStockCard(symbol);
  const c = view?.store?.card ?? null;
  const t = view?.tally ?? null;
  if (!c) return null;
  const items: Array<[string, string, string]> = [
    ["IV rank", c.ivRank.rank == null ? `collecting (${c.ivRank.days} days)` : `${Math.round(c.ivRank.rank * 100)}`, t?.ivRank.verdict ?? "collecting"],
    ["25-delta skew", c.skew ? signedNum(c.skew.skew * 100, 1, " pts") : "–", t?.skew.verdict ?? "collecting"],
    ["Put/call OI", ratio(c.ratios.pcOi), "untested"],
    ["Unusual call strikes", String(c.unusualStrikes.filter((u) => u.type === "C").length), t?.strikes.verdict ?? "collecting"],
    ["Dealer gamma (est.)", c.gex ? (c.gex.total >= 0 ? "positive" : "negative") : "–", t?.gex.verdict ?? "collecting"],
    ["Unusual prints today", String((view?.store?.rows ?? []).filter((r) => !r.excluded).length), t?.clusters.verdict ?? "collecting"],
  ];
  return (
    <div className="mt-2 rounded-lg border border-border p-2 text-xs">
      <p className="text-[11px] uppercase tracking-wider text-muted">Options chain readings ({day(view?.store?.day)})</p>
      <ul className="mt-1 grid gap-x-4 gap-y-0.5 sm:grid-cols-2">
        {items.map(([k, v, s]) => (
          <li key={k}>
            {k}: <span className="font-mono">{v}</span> <span className="text-muted">— {s}</span>
          </li>
        ))}
      </ul>
      <p className="mt-1 text-[11px] text-muted">Each reading stands alone with its own test status; none is added into a score.</p>
    </div>
  );
}
