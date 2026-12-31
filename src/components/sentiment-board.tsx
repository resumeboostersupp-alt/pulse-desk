// The Sentiment sub-tab of Stock prices, Under $10, Crypto, Futures and Currencies, and the market-wide summary on
// Today (sentiment3 stage B, 2026-12-13). Both read the newest daily record (src/lib/sentiment3-day.server.ts):
// nothing is computed on a page view. Every figure is untested: each column names the forward test that will judge it.
import { useEffect, useMemo, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { loadSentiment3Board, type S3BoardView } from "@/lib/sentiment3.functions";
import { S3_RULE, S3_TESTS, type LeanShare, type S3Class } from "@/lib/sentiment3-day";
import { Pill, type PillTone } from "@/components/ui/pill";
import { Fold } from "@/components/ui/fold";
import { PartLoading } from "@/components/tab-shell";
import { macroEntity } from "@/lib/sentiment-core/relevance";
import { toneGate } from "@/lib/sentiment-core/measured";
import { ReadFailed } from "@/components/ui/states";
import { SentimentWhere } from "@/components/sentiment-where";
import { MostViews } from "@/components/most-views";
import { loadViews, type ViewsBoard } from "@/lib/views/views.functions";

/** sentiment7 (no-lean rule): the line a board row shows in place of its media score when its market's headline matching is under the bar, or null. */
const noToneOf = (symbol: string, cls: S3Class): string | null => {
  const g = toneGate(cls === "e" ? "equity" : cls === "c" ? "crypto" : macroEntity(symbol)?.cls ?? "commodity");
  return g.shown ? null : g.line;
};

type Load = { board: S3BoardView | null; unavailable: string | null; /** sent3: read together, so the page does not move when it arrives. */ views?: Pick<ViewsBoard, "at" | "rows"> | null };
let shared: Promise<Load> | null = null;
let sharedAt = 0;

function useBoard(): Load | null {
  const load = useServerFn(loadSentiment3Board);
  const views = useServerFn(loadViews);
  const [state, setState] = useState<Load | null>(null);
  useEffect(() => {
    let live = true;
    if (!shared || Date.now() - sharedAt > 10 * 60_000) {
      sharedAt = Date.now();
      shared = Promise.all([load(), views().then((v) => v.board, () => null)]).then(([b, v]) => ({ ...b, views: v })).catch(() => ({ board: null, unavailable: "The page could not reach the server." }));
    }
    void shared.then((r) => live && setState(r));
    return () => {
      live = false;
    };
  }, [load, views]);
  return state;
}

const signed = (n: number) => `${n > 0 ? "+" : n < 0 ? "−" : ""}${Math.abs(n)}`;
const tone = (n: number | null): PillTone => (n == null ? "muted" : n >= S3_RULE.high ? "up" : n <= S3_RULE.low ? "down" : "muted");
const day = (iso: string | null) => (iso ? new Date(`${iso.slice(0, 10)}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" }) : "–");
const KIND: Record<S3Class, string> = { e: "equity", c: "crypto", f: "futures", x: "fx" };
/** tabs43: how many names the line of names with no reading spells out before "and N more". */
const QUIET_NAMED = 40;
const CLASS_WORD: Record<S3Class, string> = { e: "Stocks and funds", c: "Coins", f: "Futures and commodities", x: "Currencies" };

export type BoardList = "stocks" | "under10" | "crypto" | "futures" | "fx";
type Filter = "all" | "turning" | "disagree" | "spike";
type Sort = "expert" | "media" | "change" | "coverage";

const EMPTY_NOTE = "The first daily record is written after the first session close once this update is live (from the Dec 14 session); until then there is nothing to rank.";

export function SentimentBoard({ list, onOpen }: { list: BoardList; onOpen?: (symbol: string, kind: string, name: string) => void }) {
  const state = useBoard();
  const [filter, setFilter] = useState<Filter>("all");
  const [sort, setSort] = useState<Sort>("expert");
  const [query, setQuery] = useState("");
  const [all, setAll] = useState(false);
  const rows = useMemo(() => {
    const b = state?.board;
    if (!b) return [];
    const mine = b.rows.filter((r) => (list === "stocks" ? r.cls === "e" : list === "under10" ? r.cls === "e" && r.under10 : list === "crypto" ? r.cls === "c" : list === "futures" ? r.cls === "f" : r.cls === "x"));
    const q = query.trim().toLowerCase();
    const shown = mine.filter((r) => (filter === "turning" ? r.turningPositive : filter === "disagree" ? r.disagree === true : filter === "spike" ? r.spike : true)).filter((r) => !q || r.symbol.toLowerCase().includes(q) || r.name.toLowerCase().includes(q));
    const key = (r: (typeof shown)[number]) => (sort === "expert" ? r.expert : sort === "media" ? (r.mediaShown ? r.media : null) : sort === "change" ? r.expertChange : r.counted);
    return [...shown].sort((a, b) => {
      const ka = key(a);
      const kb = key(b);
      if (ka == null && kb == null) return b.counted - a.counted || a.symbol.localeCompare(b.symbol);
      if (ka == null) return 1;
      if (kb == null) return -1;
      return kb - ka || a.symbol.localeCompare(b.symbol);
    });
  }, [state, list, filter, sort, query]);
  // tabs11: the same grey rows as the part's own fallback while the record loads, so the page does not shrink to one
  // line and grow back (equity/sentiment moved 0.41 on 2026-12-20).
  if (!state) return <PartLoading name="What people are saying" rows={8} />;
  if (state.unavailable) return <ReadFailed what="What people are saying" detail={state.unavailable} />;
  const b = state.board;
  if (!b) return <p className="text-sm text-muted" data-s3-board-empty>{EMPTY_NOTE}</p>;
  const mediaShown = rows.some((r) => r.mediaShown);
  // tabs8: the record began 2026-12-14, so until one is five sessions old no row has a change; the column (and its
  // sort) is left out then rather than drawn as a dash in every row (the header line already says why).
  // tabs34: a list where no name has any expert reading (coins: no options, short or insider reads, and futures funds
  // only for a few) drew "none" in every row (crypto/sentiment 33.8% empty cells in the live check); the column, its
  // change and its sort are left out then, with one line saying why.
  const anyExpert = rows.some((r) => r.expert != null || r.parts === 1);
  const anyChange = anyExpert && rows.some((r) => r.expertChange != null);
  const total = b.rows.filter((r) => (list === "stocks" ? r.cls === "e" : list === "under10" ? r.cls === "e" && r.under10 : r.cls === (list === "crypto" ? "c" : list === "futures" ? "f" : "x"))).length;
  // tabs43: a name with nothing to show (no expert reading, not one counted story, no flag) is one word in a line under
  // the table instead of a row of dashes: 16 of the 28 coins were such rows (crypto/sentiment 33.8% empty cells, live
  // check 51640437766). A search keeps every match in the table.
  const silent = (r: (typeof rows)[number]) => !query.trim() && r.expert == null && r.parts !== 1 && !r.counted && !r.turningPositive && !r.disagree && !r.spike;
  const spoken = rows.filter((r) => !silent(r));
  const quiet = rows.filter(silent);
  const visible = all ? spoken : spoken.slice(0, 100);
  return (
    <section className="rounded-xl border border-border bg-surface" data-s3-board={list}>
      <header className="px-4 pt-3">
        <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
          <h3 className="t-label text-muted">What people are saying</h3>
          <Pill tone="muted" title="No score here has a passed test. Each is a registered forward test; until one passes these are descriptions, not signals.">untested</Pill>
          <span className="text-xs text-muted">record of the {day(b.day)} session{b.earlierDay ? `, change against ${day(b.earlierDay)}` : ", no earlier record to compare yet"}</span>
        </div>
        <p className="mt-1 text-xs text-muted">
          Experts: the plain mean of what option traders, short sellers, insiders, analysts in headlines and funds in the futures report did, each −100 to +100. Public and media: what independent outlets wrote; {mediaShown ? "shown as a lean" : "not worded as a lean, because the stance rule has not cleared 70% on hand-labelled headlines for this kind of asset, so only the story counts are shown"}. Social posts are not read.
        </p>
        <div className="mt-2 flex flex-wrap items-center gap-2 text-sm">
          <select value={filter} onChange={(e) => setFilter(e.target.value as Filter)} aria-label="Filter" className="min-h-8 rounded-md border border-border bg-surface px-1.5">
            <option value="all">All {total.toLocaleString("en-US")}</option>
            <option value="turning">Experts turning positive</option>
            <option value="disagree">Public and experts disagree</option>
            <option value="spike">Coverage spike</option>
          </select>
          <select value={!anyExpert && sort === "expert" ? "coverage" : sort} onChange={(e) => setSort(e.target.value as Sort)} aria-label="Sort" className="min-h-8 rounded-md border border-border bg-surface px-1.5">
            {anyExpert && <option value="expert">Sort: experts</option>}
            <option value="media">Sort: public and media</option>
            {anyChange && <option value="change">Sort: experts' change</option>}
            <option value="coverage">Sort: coverage</option>
          </select>
          <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Find a name" aria-label="Find a name" className="min-h-8 w-40 rounded-md border border-border bg-surface px-2" />
          <span className="text-xs text-muted">{rows.length.toLocaleString("en-US")} shown{quiet.length ? `, ${quiet.length.toLocaleString("en-US")} of them with no reading (named under the table)` : ""}</span>
        </div>
        {!anyExpert && rows.length > 0 && <p className="mt-1 text-xs text-muted" data-s3-no-experts>No name on this list has an expert reading stored, so the Experts column is left out.</p>}
        {filter === "disagree" && !mediaShown && <p className="mt-1 text-xs text-muted" data-s3-not-judged>Not judged for this list: the media lean is not worded yet, so no disagreement is called.</p>}
        {filter === "turning" && <p className="mt-1 text-xs text-muted">Experts at +{S3_RULE.turnLevel} or more, up {S3_RULE.turnChange} or more on the record five sessions earlier.</p>}
        {filter === "spike" && <p className="mt-1 text-xs text-muted">{S3_RULE.spikeMin} or more counted stories in 7 days, and at least {S3_RULE.spikeTimes} times the weekly rate of the 30 days before.</p>}
        <MostViews board={state.views ?? null} list={list} onOpen={onOpen} known={list === "under10" ? new Set(b.rows.filter((r) => r.under10).map((r) => r.symbol)) : undefined} />
      </header>
      {/* tabs38: the four figure columns right-aligned (scores, change, coverage), so a column's figures line up. */}
      <div className="mt-2 overflow-x-auto">
        <table className="w-full text-sm tabular-nums">
          <thead className="text-left text-xs text-muted">
            <tr>
              <th className="px-4 py-1 font-medium">Name</th>
              {anyExpert && <th className="px-2 py-1 text-right font-medium" title={`Untested: ${S3_TESTS.blend}`}>Experts</th>}
              {anyChange && <th className="px-2 py-1 text-right font-medium" title="Change on the record five sessions earlier">Change</th>}
              <th className="px-2 py-1 text-right font-medium" title={`Untested: ${S3_TESTS.media}`}>Public and media</th>
              <th className="px-2 py-1 text-right font-medium" title="Counted independent stories, 37 days (7 days)">Coverage</th>
              <th className="px-2 py-1 font-medium" title={`Untested: ${S3_TESTS.disagree}`}>Flags</th>
            </tr>
          </thead>
          <tbody>
            {visible.map((r) => (
              <tr key={r.symbol} className="border-t border-border" data-s3-row={r.symbol}>
                <td className="px-4 py-1.5">
                  {onOpen ? (
                    <button type="button" className="min-h-11 text-left underline-offset-2 hover:underline sm:min-h-0" onClick={() => onOpen(r.symbol, KIND[r.cls], r.name)}>
                      <span className="font-medium">{r.symbol}</span> <span className="text-xs text-muted">{r.name}</span>
                    </button>
                  ) : (
                    <>
                      <span className="font-medium">{r.symbol}</span> <span className="text-xs text-muted">{r.name}</span>
                    </>
                  )}
                </td>
                {anyExpert && <td className="px-2 py-1.5 text-right">{r.expert == null ? <span className="text-xs text-muted">{r.parts === 1 ? "one reading" : "none"}</span> : <Pill tone={tone(r.expert)} title={`${r.parts} readings blended`}>{signed(r.expert)}</Pill>}</td>}
                {anyChange && <td className="px-2 py-1.5 text-right text-xs">{r.expertChange == null ? <span className="text-muted">–</span> : signed(r.expertChange)}</td>}
                <td className="px-2 py-1.5 text-right">{r.media == null ? <span className="text-xs text-muted">{r.counted ? "too few" : "no coverage"}</span> : noToneOf(r.symbol, r.cls) ? <span className="text-xs text-muted" title={noToneOf(r.symbol, r.cls)!} data-s3-no-tone>no tone shown</span> : r.mediaShown ? <Pill tone={tone(r.media)}>{signed(r.media)}</Pill> : <span className="text-xs text-muted" title={`Raw reading ${signed(r.media)}, not worded: the stance rule is under the bar for this kind of asset`}>unclear</span>}</td>
                <td className="px-2 py-1.5 text-right text-xs">{r.counted} <span className="text-muted">({r.last7})</span></td>
                <td className="px-2 py-1.5 text-xs">
                  {[r.turningPositive ? "experts turning positive" : null, r.disagree ? "disagree" : null, r.spike ? "coverage spike" : null, r.under10 && list === "stocks" ? "under $10" : null].filter(Boolean).join(" · ") || <span className="text-muted" title="No flag raised for this name">none</span>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {spoken.length > 100 && !all && (
        <button type="button" onClick={() => setAll(true)} className="mx-4 my-2 text-sm text-primary underline-offset-2 hover:underline">
          Show all {spoken.length.toLocaleString("en-US")}
        </button>
      )}
      {quiet.length > 0 && (
        <p className="border-t border-border px-4 py-2 text-xs text-muted" data-s3-quiet={quiet.length}>
          No reading at all for {quiet.length.toLocaleString("en-US")} more (no expert reading, no counted story):{" "}
          {quiet.slice(0, QUIET_NAMED).map((r, i) => (
            <span key={r.symbol}>
              {i ? ", " : ""}
              {onOpen ? (
                <button type="button" className="cell-tap font-mono text-fg underline-offset-2 hover:underline" title={r.name} onClick={() => onOpen(r.symbol, KIND[r.cls], r.name)}>{r.symbol}</button>
              ) : (
                <span className="font-mono" title={r.name}>{r.symbol}</span>
              )}
            </span>
          ))}
          {quiet.length > QUIET_NAMED ? `, and ${(quiet.length - QUIET_NAMED).toLocaleString("en-US")} more (find one by name above)` : ""}.
        </p>
      )}
      {b.notes.length > 0 && <p className="border-t border-border px-4 py-2 text-xs text-warn">{b.notes.join(" · ")}</p>}
      <p className="border-t border-border px-4 py-2 text-xs text-muted">
        Stored reads only. Each name's page has the full block: the parts behind the experts' number, the stories behind the media column, and what was looked for. Forward tests, judged once on 2027-06-30: {Object.values(S3_TESTS).join(", ")}.
      </p>
      <div className="px-4 pb-3">
        <SentimentWhere />
      </div>
    </section>
  );
}

function Lean({ s, was }: { s: LeanShare; was: LeanShare | null }) {
  const pct = (n: number, of: number) => (of ? Math.round((100 * n) / of) : 0);
  const now = pct(s.positive, s.scored) - pct(s.negative, s.scored);
  const before = was && was.scored ? pct(was.positive, was.scored) - pct(was.negative, was.scored) : null;
  return (
    <span>
      <span className="text-up">{pct(s.positive, s.scored)}% positive</span>, <span className="text-down">{pct(s.negative, s.scored)}% negative</span>, {pct(s.mixed, s.scored)}% mixed
      <span className="text-muted"> of {s.scored.toLocaleString("en-US")}</span>
      {before != null && <span className="text-muted"> · net {signed(now)} against {signed(before)} five sessions earlier</span>}
    </span>
  );
}

/** Today: what share of covered names the experts lean which way, by class and stock sector, against five sessions earlier. */
export function TodaySentiment() {
  const state = useBoard();
  if (!state) return null;
  if (state.unavailable) return <ReadFailed what="The sentiment summary" detail={state.unavailable} />;
  const b = state.board;
  if (!b) return <p className="text-sm text-muted">{EMPTY_NOTE}</p>;
  const s = b.summary;
  return (
    <div className="text-sm" data-s3-today>
      <p className="text-xs text-muted">
        Experts' lean across every covered name, record of the {day(s.day)} session. Untested ({S3_TESTS.blend}). The media side is shown as story counts only while its stance rule is under the bar.
      </p>
      <ul className="mt-2 space-y-1">
        {s.byClass.filter((c) => c.experts.scored > 0 || c.mediaCounted > 0).map((c) => (
          <li key={c.cls}>
            <span className="font-medium">{CLASS_WORD[c.cls]}: </span>
            {c.experts.scored ? <Lean s={c.experts} was={c.expertsBefore} /> : <span className="text-muted">no expert reading</span>}
            <span className="text-xs text-muted"> · {c.mediaCounted.toLocaleString("en-US")} with independent stories{c.spikes ? `, ${c.spikes} with a coverage spike` : ""}</span>
          </li>
        ))}
      </ul>
      {s.bySector.length > 0 && (
        <Fold summary={`Stocks by sector (${s.bySector.length})`} className="mt-2">
          <ul className="space-y-1 text-xs">
            {s.bySector.map((x) => (
              <li key={x.sector}>
                <span className="font-medium">{x.sector}: </span>
                <Lean s={x.experts} was={x.expertsBefore} />
              </li>
            ))}
          </ul>
        </Fold>
      )}
    </div>
  );
}
