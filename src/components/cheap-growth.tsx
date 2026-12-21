import { PhoneList } from "@/components/ui/phone-list";
import { newYorkNow } from "@/lib/nyse-calendar";
import { useEffect, useState } from "react";
import { useCatalystIndex } from "@/components/catalysts";
import { GrowthRowLine, useExplosiveStages } from "@/components/growth-row";
import { GrowthCard } from "@/components/growth-card";
import { RowList } from "@/components/ui/detail-drawer";
import { View, usePageView } from "@/components/ui/page-views";
import { useSqueezeMap } from "@/components/squeeze-watch";
import { GROWTH_FILTERS, GROWTH_SORTS, UNTESTED, matchesSearch, passesGrowthFilters, sortGrowthRows, type GrowthFilter, type GrowthSort } from "@/lib/growth-row";
import { StockFactsFor } from "@/components/stock-facts";
import { CashPileLine, NewerQuarterLabel } from "@/components/cash-pile";
import { useServerFn } from "@tanstack/react-start";
import { loadCheapGrowthBoard, type GrowthLoad, type GrowthNoteData, type GrowthRow } from "@/lib/cheap-growth.functions";
import { GROWTH_RULE, type GrowthVerdict } from "@/lib/cheap-growth";
import type { GrowthTally } from "@/lib/cheap-growth";
import type { BaseTally } from "@/lib/cheap-forward";
import { COLLECTOR_EVERY_MIN, FIGURES_PER_PASS, finishSentence } from "@/lib/cheap-growth-pace";
import { Pill } from "@/components/ui/pill";
import { Fold } from "@/components/ui/fold";
import { readSavedUnder10, savedLabel } from "@/lib/saved-under-10";
import { ContextFigures, ContextLines, Hidden, LeanCell, OPTIONS_LEAN_LABEL, SentimentCellFor, SENTIMENT_LABEL, type ContextKit } from "@/components/cheap-context";
import { passes, sortRows, type Filterable } from "@/lib/cheap-context";

/** The Under $10 page's sub-tab for each list (src/lib/page-views.ts, tab "cheap"). */
// u10explode2: the early-revenue list shows on the Growing revenue sub-tab (Today's 10 took the ninth number key).
const LIST_VIEW: Record<string, string> = { G: "growing", E: "growing", N: "news" };

/** Matches LivePrices in cheap-stocks.tsx. */
type LivePrices = Record<string, { price: number; asOf: number | null }>;

const pc = (x: number | null | undefined, digits = 1) => (x == null || !Number.isFinite(x) ? "n/a" : `${(x * 100).toFixed(digits)}%`);
const money = (x: number) => (Number.isFinite(x) ? `$${x.toFixed(x < 2 ? 3 : 2)}` : "n/a");

/** A dollar amount in short form: $1.2B (billion), $3.4M (million), $560K (thousand). */
const usd = (x: number | null | undefined) => {
  if (x == null || !Number.isFinite(x)) return "–";
  const a = Math.abs(x);
  const sign = x < 0 ? "-" : "";
  if (a >= 1e9) return `${sign}$${(a / 1e9).toFixed(2)}B`;
  if (a >= 1e6) return `${sign}$${(a / 1e6).toFixed(1)}M`;
  if (a >= 1e3) return `${sign}$${Math.round(a / 1e3)}K`;
  return `${sign}$${Math.round(a)}`;
};
/** A revenue figure the source shows rounded is stored as the range it could be. */
const revenueText = (r: { lo: number; hi: number } | null) => (!r ? "–" : r.lo === r.hi ? usd(r.lo) : `${usd(r.lo)} to ${usd(r.hi)}`);

const VERDICT_WORDS: Record<GrowthVerdict, string> = {
  "NOT YET": "Record being built, nothing passed",
  PASS: "Passed the forward test",
  "NO EDGE": "No edge in the forward test",
  VOID: "Forward test void",
};

/** Fetch the growth layer once. Pass `enabled: false` when a parent already holds the load. */
export function useCheapGrowth(enabled = true): GrowthLoad | null | undefined {
  const fetchBoard = useServerFn(loadCheapGrowthBoard);
  const [load, setLoad] = useState<GrowthLoad | null | undefined>(undefined);
  useEffect(() => {
    if (!enabled) return;
    let alive = true;
    // When the database does not answer, the last saved lists stand in, marked as a saved copy.
    const fallback = async (unavailable: string): Promise<GrowthLoad> => {
      const saved = await readSavedUnder10();
      return saved ? { board: saved.growth, unavailable: null, savedAt: saved.savedAt } : { board: null, unavailable };
    };
    fetchBoard()
      .then((l) => (l.board ? l : fallback(l.unavailable)))
      .catch(() => fallback("The growth lists did not load."))
      .then((l) => alive && setLoad(l));
    return () => {
      alive = false;
    };
  }, [fetchBoard, enabled]);
  return load;
}

/**
 * The plain-words business note for one price-flagged stock, for the price arms' tables.
 * Renders nothing when there is no note for the symbol.
 */
export function GrowthNote({ symbol, notes }: { symbol: string; notes: Record<string, GrowthNoteData> | null | undefined }) {
  const n = notes?.[symbol];
  if (!n) return null;
  return (
    <span className={`block whitespace-normal text-xs ${n.status === "ok" ? "text-fg" : "text-muted"}`}>
      {n.summary}
      {n.ageNote ? <span className="text-muted"> {n.ageNote}</span> : null}
      <CashPileLine pile={n.pile} compact />
      <NewerQuarterLabel date={n.newerReported} />
    </span>
  );
}

/** One line: how often flags jumped and fell within 60 sessions, against any cheap stock, with equal weight. */
function RecordLine({ t, base }: { t: GrowthTally; base: BaseTally }) {
  if (!t.graded) {
    return (
      <p className="text-sm text-muted">
        Forward record: {t.written ? `${t.written} flags written down, none old enough to grade yet (each is graded ${GROWTH_RULE.horizon} sessions later).` : "no flags written down yet."}
      </p>
    );
  }
  return (
    <p className="text-sm">
      <span className="text-muted">Forward record: </span>
      of {t.graded.toLocaleString("en-US")} flags ({t.stocks} stocks), <span className="font-mono">{pc(t.jumpRate)}</span> rose 30% or more within {GROWTH_RULE.horizon} sessions and <span className="font-mono">{pc(t.dropRate)}</span> fell 30% or more. Any cheap stock: <span className="font-mono">{pc(base.jumpRate)}</span> rose 30%, <span className="font-mono">{pc(base.dropRate)}</span> fell 30%. Average {GROWTH_RULE.horizon}-session return {pc(t.avg)} against {pc(base.avg)}; median {pc(t.median)} against {pc(base.median)}.
    </p>
  );
}

/** The section's own sort, filters and search (growth-row.ts), applied after the page's context filters. */
export type GrowthControls = { sort: GrowthSort; filters: Set<GrowthFilter>; search: string };

function ListTable({ rows, live, day, kit, controls }: { rows: GrowthRow[]; live?: LivePrices; day: string | null; kit?: ContextKit; controls?: GrowthControls }) {
  const rowMode = !usePageView().all;
  const idx = useCatalystIndex()?.index ?? null;
  const sq = useSqueezeMap();
  const stages = useExplosiveStages();
  if (!rows.length) return <p className="mt-3 text-sm text-muted">No stock met this rule{day ? ` on ${day}` : ""}.</p>;
  const today = newYorkNow(Date.now()).day; // the New York day: a UTC day turns over at 7-8 p.m. ET
  const view = kit?.view ?? null;
  const priceOf = (r: GrowthRow) => {
    const now = live?.[r.symbol];
    return now && Number.isFinite(now.price) && now.price > 0 ? now.price : Number.isFinite(r.close) ? r.close : null;
  };
  const earningsOf = (s: string) => {
    const e = idx?.recs?.[s.toUpperCase()]?.e;
    return e ? { date: e[0], confirmed: e[2] === 1 } : null;
  };
  // The growth rows carry no list place of their own; "rank" keeps the order the list gave them.
  const all: Array<Filterable & { r: GrowthRow }> = rows.map((r, i) => ({ r, symbol: r.symbol, price: priceOf(r), ret: null, rank: i + 1, ctx: view?.rows[r.symbol] ?? null, lists: kit?.lists[r.symbol] ?? 0 }));
  const kitShown = kit ? sortRows(all.filter((x) => passes(x, kit.filters)), kit.sort) : all;
  const sortable = kitShown.map((x, i) => {
    const e = earningsOf(x.r.symbol);
    const days = e ? Math.round((Date.parse(`${e.date}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86400000) : null;
    return { ...x, name: x.r.name, facts: x.r.facts, trend: x.r.trend ?? null, leanNet: x.r.lean?.net ?? null, leanCount: x.r.lean?.count ?? null, reportInDays: days, continueKey: x.r.outlook?.sortKey ?? null, order: i };
  });
  const filtered = controls ? sortable.filter((x) => passesGrowthFilters(x, controls.filters) && matchesSearch(x, controls.search)) : sortable;
  const shown = controls ? sortGrowthRows(filtered, controls.sort) : filtered;
  const compact = kit?.compact ?? false;
  const card = ({ r, ctx }: (typeof shown)[number], full: boolean) => (
    <GrowthCard key={r.symbol} row={r} live={live} day={day} today={today} extras={{ earnings: earningsOf(r.symbol), stages }} sq={sq} compact={full ? false : compact}>
      {kit && (
        <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
          <span className="flex items-center gap-1"><span className="text-muted">Options</span><LeanCell symbol={r.symbol} kit={kit} /></span>
          <span className="flex items-center gap-1"><span className="text-muted">Sentiment</span><SentimentCellFor symbol={r.symbol} kit={kit} /></span>
        </div>
      )}
      {(full || !compact) && kit && <ContextFigures c={ctx ?? undefined} />}
      {(full || !compact) && kit && <ContextLines c={ctx ?? undefined} today={today} />}
    </GrowthCard>
  );
  return (
    <div className="mt-3">
      {shown.length === 0 && <p className="text-sm text-muted">No stock in this list matches the filters or search.</p>}
      {/* nav2: one line per company, its whole card in a drawer (every row kept); "Everything" draws every card, as before. */}
      {rowMode ? (
        shown.length > 0 && (
          <>
            <p className="mb-1.5 text-xs text-muted">{shown.length.toLocaleString("en-US")} {shown.length === 1 ? "company" : "companies"}, one line each. Press a line for the whole card (revenue bars, cash, runway, headlines, evidence); the arrow keys move between companies, Esc closes.</p>
            <RowList
              label="Companies in this list"
              columns={2}
              rows={shown}
              rowKey={(x) => x.r.symbol}
              title={(x) => `${x.r.symbol} · ${x.r.name}`}
              summary={(x) => <GrowthRowLine r={x.r} live={live} day={day} />}
              detail={(x) => <ul className="grid grid-cols-1 gap-2">{card(x, true)}</ul>}
            />
          </>
        )
      ) : (
      <ul className="grid grid-cols-1 gap-2 2xl:grid-cols-2">
        {shown.map((x) => card(x, false))}
      </ul>
      )}
      {(kit || controls) && <Hidden shown={shown.length} total={rows.length} />}
      {kit && <p className="mt-1 text-xs text-muted">{OPTIONS_LEAN_LABEL}. {SENTIMENT_LABEL}. The lines under each stock are filed facts read for context; none is used by these lists' rules or records.</p>}
      <p className="mt-1 text-xs text-muted">
        The sentence is the figures the rule read, as the source reported them on the list's day. The bars are revenue for each quarter (a faint top means the source rounds that quarter, so the true figure lies in the faint part); the number under each bar is that quarter against the same quarter a year earlier. "Speeding up" means that change rose two quarters in a row beyond what rounding could explain. Gross margin and cash from the business come from the same quarterly statements; the runway bar is cash over the latest quarter's use, out of 8 quarters; the share count change is from the company's SEC filings. K is thousand, M million, B billion. {UNTESTED}: the markers and bars are descriptions of filed figures, not a tested signal.
      </p>
      {rows.some((r) => r.quarters.length > 0) && (
        <Fold summary="Revenue quarter by quarter" hint="every quarter on file for each stock above" className="mt-3" inset lazy>
          <div className="space-y-3">
            {rows.filter((r) => r.quarters.length > 0).map((r) => (
              <div key={r.symbol}>
                <p className="text-xs font-medium"><span className="font-mono">{r.symbol}</span> <span className="font-normal text-muted">{r.name}</span></p>
                <QuarterTable quarters={r.quarters} />
              </div>
            ))}
          </div>
        </Fold>
      )}
    </div>
  );
}

/** Sort, filters and search for the three lists. */
function GrowthControlBar({ c, set }: { c: GrowthControls; set: (c: GrowthControls) => void }) {
  return (
    <div className="mt-3 flex flex-wrap items-center gap-2 text-xs">
      <label className="flex items-center gap-1">
        <span className="text-muted">Sort</span>
        <select value={c.sort} onChange={(e) => set({ ...c, sort: e.target.value as GrowthSort })} className="min-h-8 rounded-md border border-border bg-surface px-1.5">
          {GROWTH_SORTS.map(([k, label]) => (
            <option key={k} value={k}>{label}</option>
          ))}
        </select>
      </label>
      {GROWTH_FILTERS.map(([k, label]) => {
        const on = c.filters.has(k);
        return (
          <button
            key={k}
            type="button"
            aria-pressed={on}
            onClick={() => {
              const next = new Set(c.filters);
              if (on) next.delete(k);
              else next.add(k);
              set({ ...c, filters: next });
            }}
            className={`min-h-8 rounded-full border px-2 ${on ? "border-primary bg-primary/15 text-fg" : "border-border text-muted"}`}
          >
            {label}
          </button>
        );
      })}
      <input
        type="search"
        value={c.search}
        onChange={(e) => set({ ...c, search: e.target.value })}
        placeholder="Search symbol, name, headline"
        aria-label="Search the growth lists"
        className="min-h-8 w-full rounded-md border border-border bg-surface px-2 sm:w-56"
      />
    </div>
  );
}

const rate = (x: number | null | undefined) => (x == null || !Number.isFinite(x) ? "–" : `${Math.round(x * 100)}%`);

/** How each registered record is doing, numbers from the results store only ("too few to tell" until judged). */
function RecordStrip({ board }: { board: NonNullable<GrowthLoad["board"]> }) {
  const b = board.base;
  return (
    <div className="mt-3 rounded-lg border border-border p-2.5">
      <p className="text-xs font-semibold uppercase tracking-wider text-muted">How these records are doing</p>
      <ul className="mt-1 grid grid-cols-1 gap-1.5 text-xs sm:grid-cols-2 lg:grid-cols-3">
        {board.lists.map((l) => (
          <li key={l.id}>
            <span className="font-medium">{l.label}</span>{" "}
            <span className="text-muted">({GROWTH_RULE.horizon} sessions): </span>
            {l.forward.judgement ? (
              <span className={l.forward.verdict === "PASS" ? "text-up" : ""}>{VERDICT_WORDS[l.forward.verdict]}</span>
            ) : (
              <span>
                too few to tell, {l.forward.graded.toLocaleString("en-US")} of {GROWTH_RULE.target} graded
                {l.forward.graded ? `; rose 30%+ ${rate(l.forward.jumpRate)} against ${rate(b.jumpRate)} for any cheap stock, fell 30%+ ${rate(l.forward.dropRate)} against ${rate(b.dropRate)}` : ""}
              </span>
            )}
          </li>
        ))}
        {(board.accel?.tallies ?? []).map((t) => {
          const h60 = t.horizons.find((h) => h.h === 60);
          const h20 = t.horizons.find((h) => h.h === 20);
          return (
            <li key={t.id}>
              <span className="font-medium">{t.label}</span>{" "}
              <span className="text-muted">(new, 20 and 60 sessions): </span>
              <span>{t.verdictLabel}</span>
              {h20 && h20.graded > 0 && <span className="text-muted">; at 20 sessions rose 30%+ {rate(h20.jumpRate)} against {rate(h20.baseJumpRate)}</span>}
              {h60 && h60.graded > 0 && <span className="text-muted">; at 60 sessions {rate(h60.jumpRate)} against {rate(h60.baseJumpRate)}</span>}
              <span className="text-muted">. {t.written.toLocaleString("en-US")} flags written over {t.sessions.toLocaleString("en-US")} sessions.</span>
            </li>
          );
        })}
      </ul>
      {board.accel ? (
        <p className="mt-1 text-[11px] text-muted">
          The two "speeding up" records ({board.accel.registerId}) were written down before any of their rows: revenue growth rising two quarters in a row, alone and with no cash burn and shares up less than 10% in a year, against every cheap stock on the same days.
          {board.accel.day && board.accel.coverage ? ` On ${board.accel.day}: ${board.accel.coverage.acc} speeding up, ${board.accel.coverage.accp} of them also with no burn and little dilution, of ${board.accel.coverage.usable.toLocaleString("en-US")} cheap companies with usable figures (${board.accel.coverage.undecided} undecided because of rounded figures; share counts known for ${board.accel.coverage.dilutionKnown.toLocaleString("en-US")}).` : " Its first rows are written after the next close."}
        </p>
      ) : null}
    </div>
  );
}

type Quarter = GrowthRow["quarters"][number];
type Flow = GrowthNoteData["flows"][number];
type SecQuarter = NonNullable<GrowthNoteData["sec"]>["quarters"][number];

/** Same quarter when the two period ends are within ten days (28 or 29 February, a 52 or 53 week year). */
const sameQuarter = (a: string, b: string) => Math.abs(Date.parse(a) - Date.parse(b)) <= 10 * 86400000;

/** Every stored quarter for one company: revenue as the source shows it, the SEC's figure when read, cash and cash flow. */
function QuarterTable({ quarters, flows = [], sec = [] }: { quarters: Quarter[]; flows?: Flow[]; sec?: SecQuarter[] }) {
  const ends = [...quarters.map((q) => q.end)];
  for (const e of [...flows.map((f) => f.end), ...sec.map((q) => q.end)]) if (!ends.some((x) => sameQuarter(x, e))) ends.push(e);
  ends.sort();
  if (!ends.length) return <p className="text-xs text-muted">No quarter is on file.</p>;
  const hasSec = sec.length > 0;
  const hasFlows = flows.length > 0;
  return (
    <div className="mt-1 overflow-x-auto">
      <table className="w-full text-xs">
        <thead>
          <tr className="text-left text-muted">
            <th className="py-0.5 pr-3 font-medium">Quarter to</th>
            <th className="py-0.5 pr-3 text-right font-medium">Revenue</th>
            {hasSec && <th className="py-0.5 pr-3 text-right font-medium">Revenue filed with the SEC</th>}
            {hasFlows && <th className="py-0.5 pr-3 text-right font-medium">Cash held</th>}
            {hasFlows && <th className="py-0.5 text-right font-medium">Cash from the business</th>}
          </tr>
        </thead>
        <tbody>
          {ends.map((end) => {
            const q = quarters.find((x) => sameQuarter(x.end, end));
            const s = sec.find((x) => sameQuarter(x.end, end));
            const fl = flows.find((x) => sameQuarter(x.end, end));
            return (
              <tr key={end} className="border-t border-border">
                <td className="py-0.5 pr-3 font-mono">{end}</td>
                <td className="py-0.5 pr-3 text-right font-mono">{revenueText(q?.revenue ?? null)}</td>
                {hasSec && <td className="py-0.5 pr-3 text-right font-mono">{s ? `${usd(s.val)} (${s.form})` : "–"}</td>}
                {hasFlows && <td className="py-0.5 pr-3 text-right font-mono">{fl && fl.cash != null ? usd(fl.cash + (fl.shortTerm ?? 0)) : "–"}</td>}
                {hasFlows && <td className="py-0.5 text-right font-mono">{usd(fl?.ocf)}</td>}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

/** The one-time judgement of a list, once it has been made: every number the verdict rests on. */
function JudgementLine({ t }: { t: GrowthTally }) {
  const j = t.judgement;
  if (!j) return null;
  const c = j.comparison;
  const p = j.placebo;
  return (
    <p className="text-xs text-muted">
      Judged once, on flags up to {j.end}: {j.n.toLocaleString("en-US")} graded flags, {j.note}.
      {c ? ` Rose 30% or more: ${pc(c.rate)} of flags against ${pc(c.baseRate)} of any cheap stock, a gap of ${c.excess == null ? "–" : `${(c.excess * 100).toFixed(1)} points`}${c.z != null ? `, which is ${c.z.toFixed(1)} times its margin of error (the bar is ${GROWTH_RULE.seBar})` : ""}, over ${c.months} months. Average return ${pc(c.avg)} against ${pc(c.baseAvg)}.` : ""}
      {p ? ` Chance check: the gap was at least as large as ${p.beaten == null ? "–" : pc(p.beaten, 0)} of ${p.draws} random picks from the same days (95% of them stayed under ${p.p95 == null ? "–" : `${(p.p95 * 100).toFixed(1)} points`}); ${pc(p.cleared, 0)} of the random picks would have passed the rule themselves${p.broken ? ", too many for the test to be trusted" : ""}.` : ""}
    </p>
  );
}

/**
 * Three short lists for cheap stocks whose business is visibly growing: growing
 * revenue; early revenue with cash to get there; either of those with good news.
 * Each row says in plain words what the filed figures and recent headlines show,
 * and each list carries its forward record. Pass `load` (even while it is still
 * undefined, i.e. loading) to reuse a parent's fetch; leave the prop out to fetch here.
 */
export function CheapGrowthLists(props: { live?: LivePrices; load?: GrowthLoad | null; /** The Under $10 page's filters, sort, row mode and context; leave out to show the lists unfiltered. */ kit?: ContextKit; /** tabs21: the price flags' business notes are drawn by CheapPriceNotes after the price lists (Under $10). */ notesApart?: boolean }) {
  const { live, kit } = props;
  // The prop's presence, not its value, decides: a parent still loading passes undefined and must not cause a second fetch.
  const external = "load" in props;
  const [controls, setControls] = useState<GrowthControls>({ sort: "list", filters: new Set(), search: "" });
  const own = useCheapGrowth(!external);
  const load = external ? props.load : own;
  const board = load?.board ?? null;
  const rowMode = !usePageView().all;
  const anyPassed = board?.lists.some((l) => l.forward.verdict === "PASS") ?? false;
  const notes = board ? Object.values(board.notes) : [];
  const complete = notes.filter((n) => n.status !== "unread" && n.status !== "error").length;

  return (
    <div className="space-y-4">
      <View k="growing early news">
      <div className="rounded-xl border border-border bg-surface p-4">
        <h2 className="text-lg font-semibold">Under $10: is the business growing?</h2>
        <p className="mt-1 text-sm text-muted">Cheap stocks whose business is growing: revenue rising quarter after quarter, or a young company with the cash to reach revenue.</p>
        {load?.savedAt && <p className="mt-2 text-xs text-muted">{savedLabel(load.savedAt)}: the database is not answering, so these are the last saved lists.</p>}
        <Fold summary="How these lists work" hint="tests, sources and limits" className="mt-3" inset lazy>
        <ul className="list-disc space-y-1 pl-4 text-sm">
          <li>{anyPassed ? "A list has passed its forward test." : "Nothing here has passed a test yet. These are descriptions, with a record being built, not a finding."}</li>
          <li>Customer numbers are not in any free filing data, so revenue stands in for them.</li>
          <li>Figures are as last reported and can be months old; each row shows how old. Figures older than {GROWTH_RULE.maxFigureAgeDays} days are not used.</li>
          <li>The headline lean is a crude count of good and bad business words in titles. It misses sarcasm, negation and context.</li>
          <li>
            Each list is judged once, at {GROWTH_RULE.target} flagged stocks over {GROWTH_RULE.minSessions} sessions or on {GROWTH_RULE.deadline}: a flag is a JUMP if it closes 30% above its flag-day close within {GROWTH_RULE.horizon} sessions, and falls are shown with equal weight.
          </li>
          <li>This gives no advice and places no trades.</li>
        </ul>
        {board && (
          <p className="mt-3 text-xs text-muted">
            {board.day ? `Lists from the ${board.day} close; ${board.groupSize.toLocaleString("en-US")} stocks in the cheap group.` : "No session has been written down yet."}
            {board.coverage.group
              ? ` Company figures: ${board.coverage.withFigures.toLocaleString("en-US")} of ${board.coverage.group.toLocaleString("en-US")} cheap companies have them on file, ${board.coverage.nothingOnFile.toLocaleString("en-US")} have none at the source, ${(board.coverage.group - board.coverage.everRead).toLocaleString("en-US")} not read yet (each is re-read at most once a week).`
              : ""}
            {board.coverage.finish && board.coverage.group ? ` ${finishSentence(board.coverage.finish, Date.now())} Up to ${FIGURES_PER_PASS} companies are read a pass, for about a minute, when the collector runs (at most every ${COLLECTOR_EVERY_MIN} minutes); companies on one of the site's lists are read first.` : ""}
            {board.coverage.session
              ? ` On ${board.day}: ${board.coverage.session.usable.toLocaleString("en-US")} with usable figures, ${board.coverage.session.stale.toLocaleString("en-US")} too old, ${board.coverage.session.unclearG + board.coverage.session.unclearE} too close to a line to tell, ${board.coverage.session.noHeadlines} of ${board.coverage.session.headlineEligible} with no recent headlines${board.coverage.session.newsWaited ? "; the headline feed refused, so the good-news list waited" : ""}.`
              : ""}
            {board.refusals.length ? ` Reads stopped after a refusal, until someone checks: ${board.refusals.map((r) => `${r.host} (${r.status})`).join(", ")}.` : ""}
          </p>
        )}
        </Fold>
        {load === undefined && <p className="mt-3 min-h-[100dvh] text-sm text-muted">Loading…</p>}
        {load === null && <p className="mt-3 text-sm text-muted">The growth lists did not load.</p>}
        {load && !board && <p className="mt-3 text-sm text-muted">The growth lists are not available right now: {load.unavailable}</p>}
        {board?.day && <p className="mt-2 text-xs text-muted">Lists from the {board.day} close.{board.rowCoverage ? ` ${board.rowCoverage.rows} companies listed: ${board.rowCoverage.withFigures} with revenue figures, ${board.rowCoverage.withHeadlines} with stored headlines, ${board.rowCoverage.withShares} with a share count change, ${board.rowCoverage.withMargins} with gross margins (read from the next weekly re-read on).` : ""}</p>}
        {board?.revgrowth && (
          <p className="mt-1 text-xs text-muted" data-testid="revgrowth-note">
            <span className="font-medium text-fg">Will revenue growth continue?</span> Each card's top line answers from the company's own quarters.{" "}
            {board.rowCoverage?.withOutlook != null && board.rowCoverage.rows > 0 ? `${board.rowCoverage.withOutlook} of ${board.rowCoverage.rows} listed companies have a usable revenue history; ${board.rowCoverage.notATrend ?? 0} are left out as lumpy or tiny-base (a jump from a very small quarter is not a trend); ${board.rowCoverage.withEvidence ?? 0} have evidence from the latest report read so far. ` : ""}
            {board.revgrowth.headline}
            {!rowMode && board.revgrowth.lines.length > 0 && ` ${board.revgrowth.lines.join(" ")}`}
            {!rowMode && board.revgrowth.forward ? ` ${board.revgrowth.forward}` : ""}
          </p>
        )}
        {/* nav2: in a sub-tab the headline verdict stays in view and the part-by-part figures and the record strip fold (summary first); the long view shows them in full. */}
        {rowMode && board?.revgrowth && (board.revgrowth.lines.length > 0 || board.revgrowth.forward) && (
          <Fold summary="The revenue-growth test, part by part" hint="every part's figures and the live record" className="mt-2" inset lazy>
            <p className="text-xs text-muted">
              {board.revgrowth.lines.join(" ")}
              {board.revgrowth.forward ? ` ${board.revgrowth.forward}` : ""}
            </p>
          </Fold>
        )}
        {board && rowMode && (
          <Fold summary="How these records are doing" hint="each list's forward record so far" className="mt-2" inset lazy>
            <RecordStrip board={board} />
          </Fold>
        )}
        {board && !rowMode && <RecordStrip board={board} />}
        {board && <GrowthControlBar c={controls} set={setControls} />}
      </div>
      </View>
      {board &&
        board.lists.map((l) => (
          <View key={l.id} k={LIST_VIEW[l.id] ?? "growing"}>
          <section className="rounded-xl border border-border bg-surface p-4">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h3 className="text-base font-semibold">{l.label}</h3>
              <Pill tone={l.forward.verdict === "PASS" ? "up" : "muted"} dot>
                {VERDICT_WORDS[l.forward.verdict]}
              </Pill>
            </div>
            <p className="mt-1 text-sm text-muted">{l.blurb}</p>
            <ListTable rows={l.rows} live={live} day={board.day} kit={kit} controls={controls} />
            <div className="mt-3 space-y-1.5">
              <RecordLine t={l.forward} base={board.base} />
              <p className="text-xs text-muted">
                {l.forward.statusNote}.{l.forward.ageMedian != null ? ` Figures were a median ${Math.round(l.forward.ageMedian)} days old at the flag (oldest ${l.forward.ageMax}).` : ""}
                {l.id === "N" ? ` Check: the same list with the headline score flipped has ${l.forward.verdict === "NOT YET" ? `${board.flipped.written} flags written down` : `verdict ${board.flipped.verdict}`}; good news only counts if the flipped list does not also pass.` : ""}
              </p>
              <p className="text-xs text-muted">
                Counted so far: {l.forward.written.toLocaleString("en-US")} flags written down over {l.forward.sessions.toLocaleString("en-US")} sessions; {l.forward.graded.toLocaleString("en-US")} graded, {l.forward.pending.toLocaleString("en-US")} waiting for their {GROWTH_RULE.horizon} sessions, {l.forward.noPrice.toLocaleString("en-US")} closed with no price to grade.
                {l.forward.graded ? ` ${l.forward.jumps.toLocaleString("en-US")} rose 30% or more and ${l.forward.drops.toLocaleString("en-US")} fell 30% or more.` : ""}
              </p>
              <JudgementLine t={l.forward} />
            </div>
            {l.id === "N" && (
              <Fold summary="The flipped check list" hint={`${board.flippedRows.length} stocks on ${board.day ?? "–"}: bad headlines where the list above wants good ones`} className="mt-3" inset>
                <p className="text-xs text-muted">
                  This is a check on the good-news list, not a list of its own: the same rule with the headline score reversed. If it did as well as the list above, the headlines would be adding nothing. It has not passed any test.
                </p>
                <ListTable rows={board.flippedRows} live={live} day={board.day} kit={kit} controls={controls} />
                <div className="mt-3 space-y-1.5">
                  <RecordLine t={board.flipped} base={board.base} />
                  <p className="text-xs text-muted">
                    {board.flipped.statusNote}. {board.flipped.written.toLocaleString("en-US")} flags written down, {board.flipped.graded.toLocaleString("en-US")} graded, {board.flipped.pending.toLocaleString("en-US")} waiting, {board.flipped.noPrice.toLocaleString("en-US")} with no price.
                  </p>
                  <JudgementLine t={board.flipped} />
                </div>
              </Fold>
            )}
          </section>
          </View>
        ))}
      {!props.notesApart && board && notes.length > 0 && <PriceFlagNotes board={board} notes={notes} complete={complete} live={live} />}
      {board && <p className="text-xs text-muted">Test registered {board.registerId.slice(0, 10)}, forward only, before any company figure or headline was read for it. Figures from Nasdaq's public company pages; headlines from Yahoo Finance's company feed.</p>}
    </div>
  );
}

/**
 * tabs21: "The business behind today's price flags", drawn after the Under $10 price lists. It sat above them and
 * mounted when the growth lists were read (about 2.5 s in, 8,764 px on a phone), pushing the price lists the reader was
 * looking at off the screen (0.45-0.50 of layout shift on cheap/price, live check of 3b3698d7).
 */
export function CheapPriceNotes({ live, load }: { live?: LivePrices; load: GrowthLoad | null | undefined }) {
  const board = load?.board ?? null;
  if (!board) return null;
  const notes = Object.values(board.notes);
  if (!notes.length) return null;
  const complete = notes.filter((n) => n.status !== "unread" && n.status !== "error").length;
  return <PriceFlagNotes board={board} notes={notes} complete={complete} live={live} />;
}

function PriceFlagNotes({ board, notes, complete, live }: { board: NonNullable<GrowthLoad["board"]>; notes: GrowthNoteData[]; complete: number; live?: LivePrices }) {
  return (
    <View k="price">
    <section className="rounded-xl border border-border bg-surface p-4">
      <h3 className="text-base font-semibold">The business behind today's price flags</h3>
      <p className="mt-1 text-sm text-muted">
        What each stock the two price rules flagged{board.priceDay ? ` on ${board.priceDay}` : ""} actually does and what its last filed figures show, with amounts in dollars so they can be checked against the company's own report. {complete} of {notes.length} have figures read; the rest fill in over the next passes.
      </p>
      <ul className="mt-2 list-disc space-y-1 pl-4 text-xs text-muted">
        <li>The figures come from Nasdaq's public company pages, which are sometimes wrong. When a quarter is missing or far out of line with the quarters around it, no growth figure is given and the reason is shown.</li>
        <li>How long the cash lasts is the cash divided by one quarter's use. It ignores debt and any money the company could raise.</li>
        <li>These are descriptions, not a finding and not advice.</li>
      </ul>
      <PhoneList first={3} total={notes.length} noun="companies" className="mt-3 grid grid-cols-1 gap-3 lg:grid-cols-2">
        {notes.map((n) => {
          const d = n.detail;
          const now = live?.[n.symbol];
          return (
            <li key={n.symbol} className="rounded-lg border border-border p-3 text-sm">
              <div className="flex flex-wrap items-baseline justify-between gap-x-3">
                <p>
                  <span className="font-mono font-medium">{n.symbol}</span> <span className="text-muted">{n.name}</span>
                </p>
                {now && Number.isFinite(now.price) && now.price > 0 && <span className="font-mono text-xs text-muted">{money(now.price)}</span>}
              </div>
              {d.what && <p className="mt-0.5 text-xs text-muted">{d.what}</p>}
              <p className={`mt-2 ${d.status === "ok" || d.status === "no-revenue" ? "" : "text-muted"}`}>{d.revenue}</p>
              {d.cautions.length > 0 && (
                <p className="mt-1 text-xs text-down">Why: {d.cautions.join("; ")}.</p>
              )}
              {d.check && <p className="mt-1 text-xs text-muted">{d.check}</p>}
              {n.sec && (
                <p className="mt-1 text-xs text-muted">
                  SEC copy: {n.sec.quarters.length} quarter{n.sec.quarters.length === 1 ? "" : "s"} of revenue on file{n.sec.filed ? `, the newest filed on ${n.sec.filed}` : ""}{n.sec.tag ? `, reported under the line "${n.sec.tag}"` : ""}{n.sec.readAt ? `; read ${n.sec.readAt.slice(0, 10)}` : ""}.
                </p>
              )}
              {d.cash && <p className="mt-1">{d.cash}</p>}
              <CashPileLine pile={n.pile} className="mt-1" />
              <NewerQuarterLabel date={n.newerReported} className="mt-1" />
              <StockFactsFor symbol={n.symbol} className="mt-2" />
              <p className="mt-2 text-xs text-muted">{d.headlineLean}</p>
              {d.headlines.length > 0 && (
                <ul className="mt-1 space-y-0.5 text-xs">
                  {d.headlines.map((h) => (
                    <li key={h.url}>
                      <a href={h.url} target="_blank" rel="noreferrer" className="underline decoration-border underline-offset-2 hover:decoration-fg">
                        {h.title}
                      </a>{" "}
                      <span className="text-muted">({h.date.slice(0, 10)})</span>
                    </li>
                  ))}
                </ul>
              )}
              {(d.age || d.readAt) && <p className="mt-2 text-[11px] text-muted">{d.age}{d.readAt ? ` Read from the source on ${d.readAt.slice(0, 10)}.` : ""}</p>}
              {(n.quarters.length > 0 || n.flows.length > 0 || (n.sec?.quarters.length ?? 0) > 0) && (
                <Fold summary="Quarter by quarter" hint="the stored figures behind this note" className="mt-2" inset lazy>
                  <QuarterTable quarters={n.quarters} flows={n.flows} sec={n.sec?.quarters ?? []} />
                  <p className="mt-2 text-[11px] text-muted">
                    Revenue is as Nasdaq's company page shows it; a range means the page rounds the figure. {n.sec ? "The SEC column is the company's own filed figure, with the kind of report it came from (10-Q is a quarterly report, 10-K an annual one). " : ""}Cash held includes short-term investments. Cash from the business is what operations brought in over the quarter; a minus means cash was used. Figures as filed, not a tested signal.
                  </p>
                </Fold>
              )}
            </li>
          );
        })}
      </PhoneList>
    </section>
    </View>
  );
}
