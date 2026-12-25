// Today's board: only signals that passed a registered test, each with what it names today and its forward record;
// then today's alert events (watched symbols first) and the forward-test scoreboard. Everything is read from the
// kv rows the collector's "board" step keeps (src/lib/board.server.ts); this page works nothing out. Method details
// sit in closed folds. No advice, no sizing, no orders.
import { SessionAsOf } from "@/components/ui/session-as-of";
import { PhoneList } from "@/components/ui/phone-list";
import { View, ViewBar } from "@/components/ui/page-views";
import { TestLink } from "@/components/ui/site-link";
import { useEffect, useState } from "react";
import { allBlank, filledCount, sparseColumn } from "@/lib/table-columns";
import { CatalystChip, EarningsWindowChip } from "@/components/catalysts";
import { AfterHoursChip, useAfterHoursMap } from "@/components/after-hours";
import { useServerFn } from "@tanstack/react-start";
import { loadAlertsView, loadBoardView, type AlertsView, type BoardLoad, type BoardSignal, type ForwardRecord, type ScoreRow } from "@/lib/board.functions";
import { ALERT_KIND_WORDS, BOARD_LINE, MISSING, kindOn, watchedFirst } from "@/lib/board";
import { KINDS_EVENT, readKinds, setKind } from "@/components/alerts-poller";
import { edgeLedger } from "@/lib/edge-ledger-results";
import { EDGE_WORD, edgeForSignal, splitByEdge, type EdgeRow } from "@/lib/edge-ledger";
import { Panel, PanelHeader } from "@/components/ui/panel";
import { PageHeader } from "@/components/ui/page-header";
import { Fold } from "@/components/ui/fold";
import { SiteLink } from "@/components/ui/site-link";
import { boardSummaryRows } from "@/lib/board-summary";
import { Pill, type PillTone } from "@/components/ui/pill";
import { WatchStar, readWatch, useWatchSymbols, WATCH_EVENT, type WatchKind } from "@/components/watch-star";
import { SignalCellView, useSignalCells } from "@/components/signals-today";

const share = (x: number | null | undefined) => (typeof x === "number" && Number.isFinite(x) ? `${Math.round(x * 100)}%` : MISSING);
const count = (x: number | null | undefined) => (typeof x === "number" && Number.isFinite(x) ? x.toLocaleString("en-US") : MISSING);
const when = (iso: string | null | undefined) => {
  if (!iso) return MISSING;
  const t = Date.parse(iso);
  return Number.isFinite(t) ? new Date(t).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZone: "America/New_York" }) + " New York" : iso;
};
const STATUS_TONE: Record<string, PillTone> = { running: "accent", passed: "up", failed: "down", void: "muted", "too few to tell": "muted", "not started": "muted" };
const KIND_OF: Record<string, WatchKind> = { stock: "equity", future: "futures", coin: "crypto" };
const EDGE_TONE: Record<string, PillTone> = { "real edge after costs": "up", "edge before costs only": "muted", "no edge": "down", "not yet testable": "muted" };

/** Edge audit 2026-12-08: the signal's tested status and its after-cost result in one plain line. */
function EdgeLine({ edge }: { edge: EdgeRow | null }) {
  if (!edge) return null;
  return (
    <p className="mt-1 text-xs text-muted">
      <span className="mr-2">
        <Pill tone={EDGE_TONE[edge.verdict] ?? "muted"} dot>
          After costs: {EDGE_WORD[edge.verdict]}
        </Pill>
      </span>
      {edge.line}
    </p>
  );
}

export function useBoard(): BoardLoad | null | undefined {
  const fetchBoard = useServerFn(loadBoardView);
  const [load, setLoad] = useState<BoardLoad | null | undefined>(undefined);
  useEffect(() => {
    let alive = true;
    fetchBoard()
      .then((l) => alive && setLoad(l))
      .catch(() => alive && setLoad(null));
    return () => {
      alive = false;
    };
  }, [fetchBoard]);
  return load;
}

function ForwardLine({ f }: { f: ForwardRecord }) {
  return (
    <div className="text-xs text-muted">
      <span className="mr-2">
        <Pill tone={STATUS_TONE[f.status] ?? "muted"} dot>
          Forward: {f.status}
        </Pill>
      </span>
      {f.firings != null || f.graded != null ? (
        <span>
          {count(f.firings)} written · {count(f.graded)} graded{f.unit ? ` (${f.unit})` : ""}
          {f.hitRate != null && <> · hit rate {share(f.hitRate)}</>}
          {f.baseRate != null && <> against {share(f.baseRate)} for the baseline</>}
        </span>
      ) : (
        <span>No counts stored yet ({MISSING}).</span>
      )}
      {f.note && <span className="block">{f.note}</span>}
    </div>
  );
}

/** The stock symbols of a signal's names, for the shared reading. */
const stockSymbols = (firings: BoardSignal["firings"]) => firings.filter((f) => f.kind === "stock").map((f) => f.symbol);

function SignalCard({ s, onOpen }: { s: BoardSignal; onOpen?: (symbol: string, name: string | null, kind: WatchKind) => void }) {
  const shown = s.firings.slice(0, 12);
  const rest = s.firings.slice(12);
  const ahMap = useAfterHoursMap();
  // tabs13: each stock a board signal names shows its one BUY or NOT A BUY today (its Screener row's reading), so a
  // name the board lists is read the same way as everywhere else on the site.
  const read = useSignalCells(stockSymbols(s.firings));
  const row = (f: BoardSignal["firings"][number]) => (
    <li key={`${s.id}-${f.symbol}`} className="flex min-h-11 items-center gap-2 py-1">
      {f.watchable ? <WatchStar symbol={f.symbol} name={f.name} kind={KIND_OF[f.kind] ?? "equity"} /> : <span className="inline-block w-11 sm:w-8" aria-hidden="true" />}
      <span className="min-w-0 flex-1">
        {f.watchable && onOpen ? (
          <button type="button" onClick={() => onOpen(f.symbol, f.name, KIND_OF[f.kind] ?? "equity")} className="font-mono text-sm font-medium hover:text-primary">
            {f.symbol}
          </button>
        ) : f.url ? (
          <a href={f.url} target="_blank" rel="noreferrer" className="font-mono text-sm font-medium hover:text-primary">
            {f.symbol}
          </a>
        ) : (
          <span className="font-mono text-sm font-medium">{f.symbol}</span>
        )}
        {f.name && <span className="ml-2 text-xs text-muted">{f.name}</span>}
        {f.kind === "stock" && <span className="ml-2 inline-block text-xs" data-board-reading={f.symbol}><SignalCellView cell={read.cells.get(f.symbol)} notRead={read.notRead.get(f.symbol)} /></span>}
        <span className="block text-xs text-muted">{f.detail}</span>
        {f.kind === "stock" && (
          <span className="mt-0.5 flex flex-wrap items-center gap-1">
            <CatalystChip symbol={f.symbol} />
            <EarningsWindowChip symbol={f.symbol} sessions={/^breakout/.test(s.id) ? 60 : 20} />
            <AfterHoursChip symbol={f.symbol} map={ahMap} />
          </span>
        )}
      </span>
    </li>
  );
  return (
    <Panel>
      <PanelHeader eyebrow={s.lists} title={s.name} aside={<Pill tone="up" dot>{s.verdictWord}</Pill>}>
        {s.passedLine}
        <EdgeLine edge={edgeForSignal(edgeLedger, s.id)} />
      </PanelHeader>
      <div className="px-4 py-3 sm:px-5">
        <p className="text-xs uppercase tracking-wider text-muted">
          Today's list{s.asOf ? ` · as of ${s.asOf.length > 10 ? when(s.asOf) : s.asOf}` : ""} · {s.total == null ? MISSING : `${count(s.total)} named`}
          {s.total != null && s.total > s.firings.length ? ` (first ${s.firings.length} shown)` : ""}
        </p>
        {s.firings.length ? (
          <ul className="mt-1 divide-y divide-border">{shown.map(row)}</ul>
        ) : (
          <p className="mt-2 text-sm text-muted">{s.emptyNote ?? MISSING}</p>
        )}
        {rest.length > 0 && (
          <Fold summary={`${rest.length} more`} className="mt-1">
            <ul className="divide-y divide-border">{rest.map(row)}</ul>
          </Fold>
        )}
        <div className="mt-3">
          <ForwardLine f={s.forward} />
        </div>
      </div>
      <Fold summary="How it was tested">
        <p>Register entry <TestLink id={s.registerId} />. The verdict above is read from its results file through the site's test ledger, not typed in.</p>
        {s.caveat && <p className="mt-2">{s.caveat}</p>}
        <p className="mt-2">Forward record{s.forward.registerId ? <> (<TestLink id={s.forward.registerId} />)</> : ""}: {s.forwardNote}</p>
        {s.forward.measure && <p className="mt-2">Hit means: {s.forward.measure}.</p>}
        <p className="mt-2">
          {s.forwardDecides
            ? "If this forward record fails or is voided, the signal leaves the board on the next run."
            : "This forward record does not judge this signal alone, so it cannot take it off the board; a registered fault can."}
        </p>
      </Fold>
    </Panel>
  );
}

/** Today's alert events, watched symbols first. */
export function AlertsSection() {
  const fetchAlerts = useServerFn(loadAlertsView);
  const watched = useWatchSymbols();
  const [view, setView] = useState<AlertsView | null | undefined>(undefined);
  const [note, setNote] = useState("");
  const [permission, setPermission] = useState<string>("default");
  const key = [...watched].sort().join(",");
  useEffect(() => {
    setPermission(typeof Notification === "undefined" ? "unsupported" : Notification.permission);
    let alive = true;
    fetchAlerts({ data: { symbols: readWatch().map((x) => x.symbol), others: 60 } })
      .then((v) => alive && setView(v))
      .catch(() => alive && setView(null));
    return () => {
      alive = false;
    };
  }, [fetchAlerts, key]);
  const ask = async () => {
    if (typeof Notification === "undefined") return setNote("This browser cannot show notifications.");
    const answer = Notification.permission === "granted" ? "granted" : await Notification.requestPermission();
    setPermission(answer);
    setNote(answer === "granted" ? "Alerts are on for your watchlist while any page of the desk is open." : "Notifications are blocked for this site in your browser, so no alert can be shown.");
    window.dispatchEvent(new Event(WATCH_EVENT));
  };
  const events = view ? watchedFirst([...view.watched, ...view.others], watched) : [];
  return (
    <Panel id="alerts">
      <PanelHeader eyebrow="Alerts" title="Today's events" aside={permission === "granted" ? <Pill tone="up" dot>Notifications on</Pill> : permission === "unsupported" ? undefined : (
        <button type="button" onClick={ask} className="min-h-11 rounded-full border border-primary/60 px-3 text-sm text-primary hover:bg-surface-2">Turn on alerts</button>
      )}>
        A board signal naming a symbol, a move of 10% or more in a day, or options and media flipping between agreeing bullish and bearish. Starred symbols come first and are the only ones that notify.
      </PanelHeader>
      <div className="px-4 py-3 sm:px-5">
        {note && <p className="mb-2 text-sm text-muted">{note}</p>}
        <BuyFlipSwitch />
        {view === undefined ? (
          <p className="text-sm text-muted">Loading…</p>
        ) : !view || !view.day ? (
          <p className="text-sm text-muted">No events are stored yet ({MISSING}).</p>
        ) : (
          <>
            <p className="text-xs text-muted">
              {view.day} · worked out {when(view.at)} · {count(view.counts?.board)} board, {count(view.counts?.move)} big moves, {count(view.counts?.sentiment)} flips · {view.watched.length} for your watchlist
            </p>
            {events.length ? (
              // tabs35: a phone starts with the first eight events (watched first) and "Show all"; the whole list made
              // board/all 13,376 px tall on a phone in the live check (this list alone 9,519 px).
              <PhoneList first={8} total={events.length} noun="events" className="mt-2 divide-y divide-border">
                {events.map((e) => (
                  <li key={e.id} className="flex items-start gap-2 py-2">
                    <span className="pt-0.5">
                      <Pill tone={watched.has(e.symbol) ? "accent" : "muted"} dot={watched.has(e.symbol)}>
                        {e.kind === "board" ? "Board" : e.kind === "move" ? "Move" : "Flip"}
                      </Pill>
                    </span>
                    <span className="min-w-0 flex-1 text-sm">
                      <span className="font-medium">{e.title}</span>
                      <span className="block text-xs text-muted">{e.body}</span>
                    </span>
                  </li>
                ))}
              </PhoneList>
            ) : (
              <p className="mt-2 text-sm text-muted">Nothing today.</p>
            )}
            {view.counts && view.others.length < view.counts.board + view.counts.move + view.counts.sentiment - view.watched.length && (
              <p className="mt-2 text-xs text-muted">Only the first {view.others.length} events for other symbols are listed; star a symbol to see all of its own.</p>
            )}
          </>
        )}
      </div>
      <Fold summary="How alerts work">
        <p>The collector works today's events out at most every 20 minutes and keeps them in one row. While a page of the desk is open (or notifications are allowed), the browser asks every five minutes for the events on its own starred symbols and shows each new one once. The watchlist stays in this browser.</p>
        {view?.sentimentNote && <p className="mt-2">{view.sentimentNote}</p>}
        <p className="mt-2">An e-mail digest can be switched on by the site's owner (docs/alerts.md); it is off unless its keys are set.</p>
      </Fold>
    </Panel>
  );
}

/** ux2 B3: the opt-in for a notification when a starred stock turns BUY (worked out in this browser, alerts-poller.tsx). */
function BuyFlipSwitch() {
  const [on, setOn] = useState(false);
  useEffect(() => {
    const read = () => {
      const k = readKinds();
      setOn(kindOn("buy-flip", k.on, k.off));
    };
    read();
    window.addEventListener(KINDS_EVENT, read);
    return () => window.removeEventListener(KINDS_EVENT, read);
  }, []);
  return (
    <label className="mb-2 flex min-h-11 items-center gap-2 text-sm" title="About once an hour while a page of the desk is open, up to 20 starred stocks and funds are read; nothing leaves this browser but the reads.">
      <input type="checkbox" checked={on} onChange={(e) => setKind("buy-flip", e.target.checked)} className="h-5 w-5" />
      <span>Alert: {ALERT_KIND_WORDS["buy-flip"]}</span>
    </label>
  );
}

/** The scoreboard read on its own (for the Tests tab): one read of the board's row. */
export function ForwardScoreboard() {
  const load = useBoard();
  return <ScoreboardTable rows={load?.board?.scoreboard ?? null} loading={load === undefined} />;
}

/** One row per registered forward test: what it has so far, its bar and deadline, and its status. */
export function ScoreboardTable({ rows, loading }: { rows: ScoreRow[] | null; loading: boolean }) {
  const list = rows;
  // Hit rate and baseline are hidden while no test has graded a call (every row a dash): said in a line instead.
  const noHit = allBlank(list, (r) => r.hitRate);
  const noBase = allBlank(list, (r) => r.baseRate);
  // tabs44: a hit rate on only a few tests (1 of 225 in live check 51689189383, the column 224 dashes) sits beside its
  // graded count in the Graded cell, and the column goes.
  const fewHit = sparseColumn(list, (r) => r.hitRate);
  const hitCol = !noHit && !fewHit;
  return (
    <Panel id="forward-scoreboard">
      <PanelHeader eyebrow="Forward tests" title="Scoreboard">
        Every registered test that writes its calls down before the outcome, with what it has so far. A test whose store keeps no count says so in words.
        {noHit || noBase ? ` ${noHit && noBase ? "Hit rate and baseline columns are" : noHit ? "The hit rate column is" : "The baseline column is"} hidden until a test has one to show.` : ""}
        {fewHit ? (() => { const n = filledCount(list, (r) => r.hitRate); return ` Only ${n} of ${list?.length ?? 0} tests ${n === 1 ? "has" : "have"} a hit rate yet, so it is shown beside the graded count.`; })() : ""}
      </PanelHeader>
      {!list ? (
        <p className="px-4 py-4 text-sm text-muted sm:px-5">{loading ? "Loading…" : `Not stored yet (${MISSING}).`}</p>
      ) : (
        <>
        {/* tabs41: on a phone each test is a card whose name is one full-size link to its test, the first ten with "Show all";
            the 760 px table scrolled sideways there and each row's test id was an 18 px link (board/scoreboard@phone: 214 of
            486 controls under 44 px, live check 51569763880). */}
        <div className="sm:hidden" data-phone-cards="scoreboard">
          <PhoneList first={10} total={list.length} noun="tests" className="divide-y divide-border border-t border-border">
            {list.map((r) => (
              <li key={r.registerId} className="px-4 py-2 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <TestLink id={r.registerId} className="flex min-h-11 flex-1 items-center text-sm font-medium text-fg">{r.name}</TestLink>
                  <Pill tone={STATUS_TONE[r.status] ?? "muted"} dot>{r.status}</Pill>
                </div>
                {(r.note || r.measure) && <p className="text-muted">{[r.measure ? `Hit: ${r.measure}.` : null, r.note].filter(Boolean).join(" ")}</p>}
                <p className="mt-1">
                  {r.firings == null && r.graded == null ? (
                    <span className="text-muted">No count read onto this board</span>
                  ) : (
                    <>
                      Written <span className="num">{count(r.firings)}</span>{r.firings != null && r.unit ? ` ${r.unit}` : ""} · graded {r.graded == null ? <span className="text-muted">elsewhere</span> : <span className="num">{count(r.graded)}</span>}
                    </>
                  )}
                  {!noHit && r.hitRate != null ? <> · hit rate <span className="num">{share(r.hitRate)}</span></> : null}
                  {!noBase && r.baseRate != null ? <> · baseline <span className="num">{share(r.baseRate)}</span></> : null}
                </p>
                <p className="text-muted">
                  {r.bar ? `Judged at ${r.bar}` : "Its rule names no count"}{r.deadline ? ` or by ${r.deadline}` : ""} · {r.daysLeft == null ? "no date in its rule" : r.daysLeft < 0 ? "date past" : `${r.daysLeft} days left`}
                </p>
                <p className="font-mono text-[11px] text-muted">{r.registerId}{r.registered ? ` · registered ${r.registered}` : ""}</p>
              </li>
            ))}
          </PhoneList>
        </div>
        {/* tabs7-b: the table scrolls inside its box (it ran 19,923 px on a phone); the header stays pinned. */}
        <div className="relative hidden max-h-[75vh] overflow-auto sm:block" tabIndex={0} aria-label="Scoreboard, scrolls">
          <table className="w-full min-w-[760px] text-left text-sm">
            <thead className="sticky top-0 z-10 bg-surface text-xs text-muted">
              <tr className="border-b border-border">
                <th className="px-4 py-2 font-medium">Test</th>
                <th className="px-2 py-2 font-medium">Registered</th>
                <th className="px-2 py-2 text-right font-medium">Written</th>
                <th className="px-2 py-2 text-right font-medium">Graded</th>
                {hitCol && <th className="px-2 py-2 text-right font-medium">Hit rate</th>}
                {!noBase && <th className="px-2 py-2 text-right font-medium">Baseline</th>}
                <th className="px-2 py-2 font-medium">Judged at</th>
                <th className="px-2 py-2 text-right font-medium">Days left</th>
                <th className="px-4 py-2 font-medium">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {list.map((r) => (
                <tr key={r.registerId} className="align-top">
                  <td className="px-4 py-2">
                    <span className="font-medium">{r.name}</span>
                    <TestLink id={r.registerId} className="block font-mono text-[11px] text-muted" />
                    {(r.note || r.measure) && <span className="block text-xs text-muted">{[r.measure ? `Hit: ${r.measure}.` : null, r.note].filter(Boolean).join(" ")}</span>}
                  </td>
                  <td className="px-2 py-2 font-mono text-xs">{r.registered ?? MISSING}</td>
                  {r.firings == null && r.graded == null ? (
                    <td colSpan={2} className="px-2 py-2 text-right text-xs text-muted" title="This test's store keeps no written or graded count that the collector reads onto this board; its own page and the register hold its record.">
                      no count read onto this board
                    </td>
                  ) : (
                    <>
                      <td className="px-2 py-2 text-right font-mono text-xs">{count(r.firings)}{r.firings != null && r.unit ? <span className="block text-muted">{r.unit}</span> : null}</td>
                      <td className="px-2 py-2 text-right font-mono text-xs">{r.graded == null ? <span className="font-sans text-muted" title="This record grades its rows into a separate store; its own page has the graded figures.">graded elsewhere</span> : count(r.graded)}{fewHit && r.hitRate != null ? <span className="block font-sans text-fg" data-hit-in-graded="">{share(r.hitRate)} hit</span> : null}</td>
                    </>
                  )}
                  {hitCol && <td className="px-2 py-2 text-right font-mono text-xs">{share(r.hitRate)}</td>}
                  {!noBase && <td className="px-2 py-2 text-right font-mono text-xs">{share(r.baseRate)}</td>}
                  <td className="px-2 py-2 text-xs">{r.bar ?? <span className="text-muted">its rule names no count</span>}{r.deadline ? <span className="block text-muted">or {r.deadline}</span> : null}</td>
                  <td className="px-2 py-2 text-right font-mono text-xs">{r.daysLeft == null ? <span className="font-sans text-muted">no date in its rule</span> : r.daysLeft < 0 ? "past" : r.daysLeft}</td>
                  <td className="px-4 py-2"><Pill tone={STATUS_TONE[r.status] ?? "muted"} dot>{r.status}</Pill></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        </>
      )}
      <Fold summary="Where these figures come from">
        <p>Names, dates and statuses come from the register (research/register.json) and the site's test ledger. The counts come from each test's own stored record, read by the collector into one row. "Judged at" quotes the first count the test's pass rule names, and the date is the last one it gives. A test whose store keeps no count says "no count read onto this board" rather than a guess.</p>
      </Fold>
    </Panel>
  );
}

/** The Today's board tab. */
export function BoardTab({ onOpen }: { onOpen?: (symbol: string, name: string | null, kind: WatchKind) => void }) {
  const load = useBoard();
  const board = load?.board ?? null;
  return (
    <div className="space-y-4">
      {/* Round 3: the same page header as every tab, instead of a title inside a card. */}
      <PageHeader title="Today's board" what="Signals that passed a test, and what they name today." className="!mb-2">
        <p>
          <span className="font-medium text-fg">{board?.line ?? BOARD_LINE}</span> Everything else on the site is context. Nothing here is advice; no sizes, no orders.
        </p>
        {/* fresh1: the board's session as a chip, amber when a newer close is due and the board was not rebuilt. */}
        {board || load === undefined ? <p className="mt-1"><SessionAsOf day={board?.day} hold /></p> : null}
        <p className="mt-1 text-xs">{board ? `Worked out ${when(board.at)}.` : load === undefined ? "Loading…" : load?.unavailable ? `Not available: ${load.unavailable}` : load === null ? "The board could not be read just now; reloading the page asks again." : "The board has not been worked out yet."}</p>
      </PageHeader>
      <ViewBar />
      <View k="signals" className="space-y-4">
      {/* tabs22: the signals hold a screen while the board is read: "Alerts · Today's events" sat under them in view and
          was pushed off the screen when 9,000 px of cards landed above it (0.37 of board/all's 0.52 on a phone, live check
          50713420589). */}
      {load === undefined && <p className="min-h-[100dvh] text-sm text-muted" data-board-loading="">Loading…</p>}
      {board && !board.signals.length && <p className="text-sm text-muted">No signal is on the board today.</p>}
      {board && board.signals.length > 0 && (() => {
        // Edge audit 2026-12-08: only a signal with a real edge after realistic costs is shown as a pick; the others
        // passed their registered test but showed no after-cost edge, so they sit below as context, folded.
        const { picks, context } = splitByEdge(board.signals, edgeLedger);
        return (
          <>
            {picks.length ? (
              <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
                {picks.map((s) => <SignalCard key={s.id} s={s} onOpen={onOpen} />)}
              </div>
            ) : (
              <p className="text-sm text-muted">No signal on the board has shown an edge after realistic trading costs yet, so none is shown as a pick. The {context.length} that passed a test are below as context, each with what it showed after costs.</p>
            )}
            {/* tabs1 stage A: the folded signals, one open line each, so the first view is not one closed fold. */}
            {context.length > 0 && (
              <Panel label="Every signal on the board, one line each">
                <PanelHeader eyebrow="At a glance" title="Every signal that passed a test, one line each">
                  <p>What each names today and what it showed after realistic trading costs. Its full card, with every name and its forward record, is in the fold below.</p>
                </PanelHeader>
                <div className="overflow-x-auto px-4 pb-3 sm:px-5">
                  <table className="w-full text-left text-sm">
                    <thead className="text-xs text-muted">
                      <tr className="border-b border-border">
                        <th className="py-1.5 pr-3 font-medium">Signal</th>
                        <th className="py-1.5 pr-3 font-medium">Names today</th>
                        <th className="py-1.5 pr-3 font-medium">Passed</th>
                        <th className="py-1.5 font-medium">After costs</th>
                      </tr>
                    </thead>
                    <tbody>
                      {boardSummaryRows([...picks, ...context], (id) => { const e = edgeForSignal(edgeLedger, id); return e ? EDGE_WORD[e.verdict] : null; }).map((r) => (
                        <tr key={r.id} className="border-b border-border last:border-0 align-top">
                          <td className="py-1.5 pr-3">{r.name}</td>
                          <td className="py-1.5 pr-3 text-xs text-muted">{r.names}</td>
                          <td className="py-1.5 pr-3 text-xs">{r.passed}</td>
                          <td className="py-1.5 text-xs">{r.afterCosts}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  <p className="mt-2 text-xs text-muted">
                    Today's open buying windows, with why each is open: <SiteLink to={{ tab: "windows" }} className="underline underline-offset-2">Open windows</SiteLink>.
                  </p>
                </div>
              </Panel>
            )}
            {context.length > 0 && (
              <Panel>
                <Fold summary={`Context, not picks: ${context.length} signal${context.length === 1 ? "" : "s"} that passed a test but showed no edge after costs`} hint="what each names today and why it is not a pick">
                  <p className="text-xs text-muted">Each passed its registered test, and that verdict stands. The edge ledger (research/edge-ledger-2026-12-08.md) then asked what a trader would: does the gap survive realistic costs, the whole register's multiple testing, the obvious baseline and recent years? These did not, or cannot yet be told.</p>
                  <div className="mt-3 grid grid-cols-1 gap-4 xl:grid-cols-2">
                    {context.map((s) => <SignalCard key={s.id} s={s} onOpen={onOpen} />)}
                  </div>
                </Fold>
              </Panel>
            )}
          </>
        );
      })()}
      {board && board.dropped.length > 0 && (
        <Panel>
          <Fold summary={`${board.dropped.length} signal${board.dropped.length === 1 ? "" : "s"} taken off the board`}>
            <ul className="list-disc space-y-1 pl-4">
              {board.dropped.map((d) => (
                <li key={d.id}>
                  {d.name} ({d.registerId}): {d.why}
                </li>
              ))}
            </ul>
          </Fold>
        </Panel>
      )}
      </View>
      <View k="events"><AlertsSection /></View>
      <View k="scoreboard"><ScoreboardTable rows={board?.scoreboard ?? null} loading={load === undefined} /></View>
    </div>
  );
}
