import { useEffect, useState } from "react";
import { StockFactsFor } from "@/components/stock-facts";
import { useServerFn } from "@tanstack/react-start";
import { loadCheapGrowthBoard, type GrowthLoad, type GrowthNoteData, type GrowthRow } from "@/lib/cheap-growth.functions";
import { GROWTH_RULE, type GrowthVerdict } from "@/lib/cheap-growth";
import type { GrowthTally } from "@/lib/cheap-growth";
import type { BaseTally } from "@/lib/cheap-forward";
import { Pill } from "@/components/ui/pill";

/** Matches LivePrices in cheap-stocks.tsx. */
type LivePrices = Record<string, { price: number; asOf: number | null }>;

const pc = (x: number | null | undefined, digits = 1) => (x == null || !Number.isFinite(x) ? "n/a" : `${(x * 100).toFixed(digits)}%`);
const signed = (x: number) => `${x >= 0 ? "+" : ""}${(x * 100).toFixed(1)}%`;
const money = (x: number) => (Number.isFinite(x) ? `$${x.toFixed(x < 2 ? 3 : 2)}` : "n/a");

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
    fetchBoard()
      .then((l) => alive && setLoad(l))
      .catch(() => alive && setLoad(null));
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
      of {t.graded.toLocaleString()} flags ({t.stocks} stocks), <span className="font-mono">{pc(t.jumpRate)}</span> rose 30% or more within {GROWTH_RULE.horizon} sessions and <span className="font-mono">{pc(t.dropRate)}</span> fell 30% or more. Any cheap stock: <span className="font-mono">{pc(base.jumpRate)}</span> rose 30%, <span className="font-mono">{pc(base.dropRate)}</span> fell 30%. Average {GROWTH_RULE.horizon}-session return {pc(t.avg)} against {pc(base.avg)}; median {pc(t.median)} against {pc(base.median)}.
    </p>
  );
}

function ListTable({ rows, live, day }: { rows: GrowthRow[]; live?: LivePrices; day: string | null }) {
  if (!rows.length) return <p className="mt-3 text-sm text-muted">No stock met this rule{day ? ` on ${day}` : ""}.</p>;
  return (
    <div className="mt-3 overflow-x-auto">
      <table className="w-full min-w-[34rem] text-sm">
        <thead>
          <tr className="text-left text-xs uppercase tracking-wider text-muted">
            <th className="py-1 pr-3 font-medium">Symbol</th>
            <th className="py-1 pr-3 font-medium">Name</th>
            <th className="py-1 pr-3 text-right font-medium">Price</th>
            <th className="py-1 font-medium">The business, in plain words</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => {
            const now = live?.[r.symbol];
            const fresh = now && Number.isFinite(now.price) && now.price > 0 ? now : null;
            return (
              <tr key={r.symbol} className="border-t border-border align-top">
                <td className="py-1.5 pr-3 font-mono">
                  {r.symbol}
                  {!r.counted && <span className="block text-[10px] text-muted" title={`Already counted in this list in the last ${GROWTH_RULE.horizon} sessions, so not counted again in the record.`}>listed earlier</span>}
                </td>
                <td className="max-w-[12rem] truncate py-1.5 pr-3" title={r.name}>{r.name}</td>
                <td className="whitespace-nowrap py-1.5 pr-3 text-right font-mono">
                  {fresh ? (
                    <span title={`Live. Close on ${day} was ${money(r.close)}.`}>
                      {money(fresh.price)} <span className={`text-xs ${fresh.price >= r.close ? "text-up" : "text-down"}`}>{signed(fresh.price / r.close - 1)}</span>
                    </span>
                  ) : (
                    <span title={`Close on ${day}`}>{money(r.close)}</span>
                  )}
                </td>
                <td className="py-1.5">
                  {r.summary}
                  {r.ageNote && <span className="block text-xs text-muted">{r.ageNote}</span>}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

/**
 * Three short lists for cheap stocks whose business is visibly growing: growing
 * revenue; early revenue with cash to get there; either of those with good news.
 * Each row says in plain words what the filed figures and recent headlines show,
 * and each list carries its forward record. Pass `load` (even while it is still
 * undefined, i.e. loading) to reuse a parent's fetch; leave the prop out to fetch here.
 */
export function CheapGrowthLists(props: { live?: LivePrices; load?: GrowthLoad | null }) {
  const { live } = props;
  // The prop's presence, not its value, decides: a parent still loading passes undefined and must not cause a second fetch.
  const external = "load" in props;
  const own = useCheapGrowth(!external);
  const load = external ? props.load : own;
  const board = load?.board ?? null;
  const anyPassed = board?.lists.some((l) => l.forward.verdict === "PASS") ?? false;
  const notes = board ? Object.values(board.notes) : [];
  const complete = notes.filter((n) => n.status !== "unread" && n.status !== "error").length;

  return (
    <div className="space-y-4">
      <div className="rounded-xl border border-border bg-surface p-4">
        <h2 className="text-lg font-semibold">Under $10: is the business growing?</h2>
        <p className="mt-1 text-sm text-muted">
          A cheap price says little on its own. For the same cheap stocks, this looks at whether the company is building a business: revenue rising quarter after quarter, or a young company with enough cash to reach revenue, and whether its recent headlines lean good or bad.
        </p>
        <ul className="mt-3 list-disc space-y-1 pl-4 text-sm">
          <li>{anyPassed ? "A list has passed its forward test." : "Nothing here has passed a test yet. These are descriptions, with a record being built, not a finding."}</li>
          <li>Customer numbers are not in any free filing data, so revenue stands in for them.</li>
          <li>Figures are as last reported and can be months old; each row shows how old. Figures older than {GROWTH_RULE.maxFigureAgeDays} days are not used.</li>
          <li>The headline lean is a crude count of good and bad business words in titles. It misses sarcasm, negation and context.</li>
          <li>
            Each list is judged once, at {GROWTH_RULE.target} flagged stocks over {GROWTH_RULE.minSessions} sessions or on {GROWTH_RULE.deadline}: a flag is a JUMP if it closes 30% above its flag-day close within {GROWTH_RULE.horizon} sessions, and falls are shown with equal weight.
          </li>
          <li>This gives no advice and places no trades.</li>
        </ul>
        {load === undefined && <p className="mt-3 text-sm text-muted">Loading…</p>}
        {load === null && <p className="mt-3 text-sm text-muted">The growth lists did not load.</p>}
        {load && !board && <p className="mt-3 text-sm text-muted">No growth record on this host: {load.unavailable}</p>}
        {board && (
          <p className="mt-3 text-xs text-muted">
            {board.day ? `Lists from the ${board.day} close; ${board.groupSize.toLocaleString()} stocks in the cheap group.` : "No session has been written down yet."}
            {board.coverage.group
              ? ` Company figures: ${board.coverage.withFigures.toLocaleString()} of ${board.coverage.group.toLocaleString()} cheap companies have them on file, ${board.coverage.nothingOnFile.toLocaleString()} have none at the source, ${(board.coverage.group - board.coverage.everRead).toLocaleString()} not read yet (each is re-read at most once a week).`
              : ""}
            {board.coverage.session
              ? ` On ${board.day}: ${board.coverage.session.usable.toLocaleString()} with usable figures, ${board.coverage.session.stale.toLocaleString()} too old, ${board.coverage.session.unclearG + board.coverage.session.unclearE} too close to a line to tell, ${board.coverage.session.noHeadlines} of ${board.coverage.session.headlineEligible} with no recent headlines${board.coverage.session.newsWaited ? "; the headline feed refused, so the good-news list waited" : ""}.`
              : ""}
            {board.refusals.length ? ` Reads stopped after a refusal, until someone checks: ${board.refusals.map((r) => `${r.host} (${r.status})`).join(", ")}.` : ""}
          </p>
        )}
      </div>
      {board &&
        board.lists.map((l) => (
          <section key={l.id} className="rounded-xl border border-border bg-surface p-4">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h3 className="text-base font-semibold">{l.label}</h3>
              <Pill tone={l.forward.verdict === "PASS" ? "up" : "muted"} dot>
                {VERDICT_WORDS[l.forward.verdict]}
              </Pill>
            </div>
            <p className="mt-1 text-sm text-muted">{l.blurb}</p>
            <ListTable rows={l.rows} live={live} day={board.day} />
            <div className="mt-3 space-y-1.5">
              <RecordLine t={l.forward} base={board.base} />
              <p className="text-xs text-muted">
                {l.forward.statusNote}.{l.forward.ageMedian != null ? ` Figures were a median ${Math.round(l.forward.ageMedian)} days old at the flag (oldest ${l.forward.ageMax}).` : ""}
                {l.id === "N" ? ` Check: the same list with the headline score flipped has ${l.forward.verdict === "NOT YET" ? `${board.flipped.written} flags written down` : `verdict ${board.flipped.verdict}`}; good news only counts if the flipped list does not also pass.` : ""}
              </p>
            </div>
          </section>
        ))}
      {board && notes.length > 0 && (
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
          <ul className="mt-3 grid grid-cols-1 gap-3 lg:grid-cols-2">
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
                  {d.cash && <p className="mt-1">{d.cash}</p>}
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
                </li>
              );
            })}
          </ul>
        </section>
      )}
      {board && <p className="text-xs text-muted">Test registered {board.registerId.slice(0, 10)}, forward only, before any company figure or headline was read for it. Figures from Nasdaq's public company pages; headlines from Yahoo Finance's company feed.</p>}
    </div>
  );
}
