import { useEffect, useMemo, useRef, useState } from "react";
import { fmtSignedPct } from "@/components/ui/format";
import { takeOptionsFocus } from "@/lib/options-focus";
import { nyTime } from "@/lib/feed-freshness";
import { useServerFn } from "@tanstack/react-start";
import { loadOptions, type BoardRow, type OptionsLoad } from "@/lib/options.functions";
import { OPTIONS_RULE } from "@/lib/options-activity";
import type { ArmTally, ChainSummary } from "@/lib/options-activity";
import { Pill } from "@/components/ui/pill";
import { Fold } from "@/components/ui/fold";

const int = (x: number) => Math.round(x).toLocaleString("en-US");
const pc = (x: number | null | undefined, digits = 1) => (x == null || !Number.isFinite(x) ? "n/a" : `${(x * 100).toFixed(digits)}%`);
const signed = (x: number | null) => (x == null || !Number.isFinite(x) ? "n/a" : fmtSignedPct(x, 2));
// New York time, labelled ET (feed audit 2026-12-05: the clock was the browser's own, unlabelled).
const when = (iso: string) => nyTime(Date.parse(iso));

const LEAN_WORDS: Record<BoardRow["lean"], string> = { "call-heavy": "Mostly calls", "put-heavy": "Mostly puts", mixed: "Mixed" };

const STATUS_WORDS: Record<ArmTally["status"], string> = {
  "not registered": "Test not started",
  collecting: "Still collecting",
  PASS: "Passed the forward test",
  "NO EDGE": "No edge in the forward test",
  VOID: "Forward test void",
};

/** Calls against puts as a small bar: the call share filled from the left. */
function LeanBar({ share }: { share: number | null }) {
  if (share == null) return <span className="text-muted">n/a</span>;
  return (
    <span className="inline-flex items-center gap-2" title={`Calls ${pc(share, 0)}, puts ${pc(1 - share, 0)}`}>
      <span className="relative inline-block h-2 w-16 overflow-hidden rounded-full bg-down/40" aria-hidden="true">
        <span className="absolute inset-y-0 left-0 bg-up" style={{ width: `${Math.round(share * 100)}%` }} />
      </span>
      <span className="font-mono text-xs">{pc(share, 0)}</span>
    </span>
  );
}

type SortKey = "symbol" | "total" | "multiple" | "callShare";

function StockTable({ rows, label, empty, showMultiple }: { rows: BoardRow[]; label: string; empty: string; showMultiple: boolean }) {
  const [typed, setTyped] = useState("");
  const [sort, setSort] = useState<{ key: SortKey; down: boolean }>({ key: showMultiple ? "multiple" : "total", down: true });
  // Opened from another tab at one stock (the Under $10 page's "options busy" mark): filter to it and bring it into view.
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const f = takeOptionsFocus(rows.map((r) => r.symbol));
    if (!f) return;
    setTyped(f);
    // After the filtered table has drawn, so the row is where the scroll lands.
    window.setTimeout(() => box.current?.scrollIntoView({ block: "start" }), 50);
  }, [rows]);
  const shown = useMemo(() => {
    const q = typed.trim().toLowerCase();
    const kept = q ? rows.filter((r) => r.symbol.toLowerCase().includes(q) || (r.name ?? "").toLowerCase().includes(q)) : rows;
    const value = (r: BoardRow): number | string => (sort.key === "symbol" ? r.symbol : sort.key === "total" ? r.total : sort.key === "multiple" ? (r.multiple ?? -1) : (r.callShare ?? -1));
    return [...kept].sort((a, b) => {
      const x = value(a);
      const y = value(b);
      const c = x < y ? -1 : x > y ? 1 : 0;
      return sort.down ? -c : c;
    });
  }, [rows, typed, sort]);
  const head = (key: SortKey, text: string, right = true) => (
    <th className={`py-1 pr-3 font-medium ${right ? "text-right" : ""}`} aria-sort={sort.key === key ? (sort.down ? "descending" : "ascending") : "none"}>
      <button type="button" className="uppercase tracking-wider hover:text-fg" onClick={() => setSort((s) => ({ key, down: s.key === key ? !s.down : key !== "symbol" }))}>
        {text}
        {sort.key === key ? (sort.down ? " ↓" : " ↑") : ""}
      </button>
    </th>
  );
  return (
    <div ref={box} className="mt-3 scroll-mt-40">
      <input type="search" aria-label={`Search ${label}`} value={typed} onChange={(e) => setTyped(e.target.value)} placeholder="Filter symbol or name" className="min-h-11 w-full rounded-lg border border-border bg-bg px-3 text-base sm:w-64 sm:text-sm" />
      {!shown.length ? (
        <p className="mt-3 text-sm text-muted">{rows.length ? "Nothing matches." : empty}</p>
      ) : (
        <div className="mt-2 overflow-x-auto">
          <table className="w-full min-w-[52rem] text-sm">
            <thead>
              <tr className="text-left text-xs uppercase tracking-wider text-muted">
                {head("symbol", "Symbol", false)}
                <th className="py-1 pr-3 font-medium">Name</th>
                {head("total", "Contracts")}
                <th className="py-1 pr-3 text-right font-medium">Calls</th>
                <th className="py-1 pr-3 text-right font-medium">Puts</th>
                {showMultiple && <th className="py-1 pr-3 text-right font-medium">Usual a trading day</th>}
                {showMultiple && <th className="py-1 pr-3 text-right font-medium">Trading days on record</th>}
                {showMultiple && head("multiple", "Times usual")}
                {head("callShare", "Calls vs puts", false)}
                <th className="py-1 font-medium">Lean</th>
              </tr>
            </thead>
            <tbody>
              {shown.map((r) => (
                <tr key={r.symbol} className="border-t border-border">
                  <td className="py-1.5 pr-3 font-mono">{r.symbol}</td>
                  <td className="max-w-[14rem] truncate py-1.5 pr-3" title={r.name ?? "Not a listed common stock on the site's list (a fund, an index or other)"}>
                    {r.name ?? <span className="text-muted">Fund, index or other</span>}
                  </td>
                  <td className="py-1.5 pr-3 text-right font-mono" title={`Calls ${int(r.calls)}, puts ${int(r.puts)}`}>{int(r.total)}</td>
                  <td className="py-1.5 pr-3 text-right font-mono">{Number.isFinite(r.calls) ? int(r.calls) : "–"}</td>
                  <td className="py-1.5 pr-3 text-right font-mono">{Number.isFinite(r.puts) ? int(r.puts) : "–"}</td>
                  {showMultiple && <td className="py-1.5 pr-3 text-right font-mono">{r.usual != null && Number.isFinite(r.usual) ? int(r.usual) : "–"}</td>}
                  {showMultiple && <td className="py-1.5 pr-3 text-right font-mono">{Number.isFinite(r.sessions) ? r.sessions : "–"}</td>}
                  {showMultiple && (
                    <td className="py-1.5 pr-3 text-right font-mono" title={r.usual != null ? `Usual: ${int(r.usual)} a session over ${r.sessions} sessions` : "No sessions on record"}>
                      {r.multiple != null ? `${r.multiple.toFixed(1)}x` : r.sessions ? "none before" : "n/a"}
                    </td>
                  )}
                  <td className="py-1.5 pr-3"><LeanBar share={r.callShare} /></td>
                  <td className="py-1.5">{LEAN_WORDS[r.lean]}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {showMultiple && <p className="mt-1 text-xs text-muted">"Usual a trading day" is the stock's own average number of contracts over its earlier recorded trading days, and "Trading days on record" is how many of those there are. A call is a contract that gains if the price rises; a put gains if it falls.</p>}
        </div>
      )}
    </div>
  );
}

type FlagRow = NonNullable<OptionsLoad["board"]>["flags"][number];

/** Every flag the forward test has written down, one row each, with its outcome once graded. */
function FlagsFold({ flags, stored }: { flags: FlagRow[]; stored: number }) {
  const [side, setSide] = useState<"all" | "call" | "put">("all");
  const shown = side === "all" ? flags : flags.filter((f) => f.arm === side);
  const n = (x: number | null) => (x == null ? "–" : int(x));
  return (
    <Fold summary="Every flag, one by one" hint={`${stored.toLocaleString("en-US")} written down${stored > flags.length ? `, the newest ${flags.length} shown` : ""}`} className="mt-3" inset>
      {!flags.length ? (
        <p className="text-sm text-muted">No flag has been written down yet.</p>
      ) : (
        <>
          <div className="flex flex-wrap gap-2 text-xs">
            {(["all", "call", "put"] as const).map((k) => (
              <button key={k} type="button" aria-pressed={side === k} onClick={() => setSide(k)} className={`min-h-9 rounded-lg border px-3 ${side === k ? "border-primary text-fg" : "border-border text-muted"}`}>
                {k === "all" ? "Both sides" : k === "call" ? "Mostly calls" : "Mostly puts"}
              </button>
            ))}
          </div>
          <div className="mt-2 overflow-x-auto">
            <table className="w-full min-w-[52rem] text-xs">
              <thead>
                <tr className="text-left uppercase tracking-wider text-muted">
                  <th className="py-1 pr-3 font-medium">Trading day</th>
                  <th className="py-1 pr-3 font-medium">Stock</th>
                  <th className="py-1 pr-3 font-medium">Side</th>
                  <th className="py-1 pr-3 text-right font-medium">Calls</th>
                  <th className="py-1 pr-3 text-right font-medium">Puts</th>
                  <th className="py-1 pr-3 text-right font-medium">Usual a trading day</th>
                  <th className="py-1 pr-3 text-right font-medium">Times usual</th>
                  <th className="py-1 pr-3 text-right font-medium">5 trading days later</th>
                  <th className="py-1 pr-3 text-right font-medium">All optionable stocks</th>
                  <th className="py-1 pr-3 text-right font-medium">Difference</th>
                  <th className="py-1 font-medium">Earnings day?</th>
                </tr>
              </thead>
              <tbody>
                {shown.map((f) => (
                  <tr key={`${f.arm}-${f.symbol}-${f.day}`} className="border-t border-border">
                    <td className="py-1 pr-3 font-mono">{f.day}</td>
                    <td className="py-1 pr-3">
                      <span className="font-mono">{f.symbol}</span>
                      {f.name && f.name !== f.symbol ? <span className="ml-1 text-muted">{f.name}</span> : null}
                    </td>
                    <td className="py-1 pr-3">{f.arm === "call" ? "Mostly calls" : "Mostly puts"}{f.callShare != null ? <span className="text-muted"> ({pc(f.callShare, 0)} calls)</span> : null}</td>
                    <td className="py-1 pr-3 text-right font-mono">{n(f.calls)}</td>
                    <td className="py-1 pr-3 text-right font-mono">{n(f.puts)}</td>
                    <td className="py-1 pr-3 text-right font-mono">{n(f.usual)}{f.sessions != null ? <span className="text-muted"> / {f.sessions}</span> : null}</td>
                    <td className="py-1 pr-3 text-right font-mono">{f.multiple != null ? `${f.multiple.toFixed(1)}x` : "–"}</td>
                    <td className="py-1 pr-3 text-right font-mono">{f.ret != null ? signed(f.ret) : f.noPrice ? "no price" : "waiting"}</td>
                    <td className="py-1 pr-3 text-right font-mono">{f.base != null ? signed(f.base) : "–"}</td>
                    <td className="py-1 pr-3 text-right font-mono">{f.ret != null && f.base != null ? signed(f.ret - f.base) : "–"}</td>
                    <td className="py-1">{f.earnings == null ? <span className="text-muted">not known</span> : f.earnings ? "yes" : "no"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="mt-2 text-xs text-muted">
            "Usual a trading day" shows the stock's own average contracts and, after the slash, how many earlier trading days it is drawn from. "5 trading days later" is the stock's price change over the five trading days after the flag; the next column is the average change of every stock with options over the same days. One flag's outcome means nothing by itself: the test above is judged once, on all of them together, and has not decided anything.
          </p>
        </>
      )}
    </Fold>
  );
}

function ChainFold({ c }: { c: ChainSummary }) {
  return (
    <details className="rounded-lg border border-border">
      <summary className="cursor-pointer px-3 py-2 text-sm">
        <span className="font-mono">{c.symbol}</span>
        <span className="text-muted"> · read {when(c.at)}{c.move ? ` · options price a move of about ±${pc(c.move.move)} by ${c.move.expiry}` : ""}</span>
      </summary>
      <div className="border-t border-border px-3 py-2">
        <p className="text-xs text-muted">
          Price {c.spot.toFixed(2)}{c.source === "alpaca" ? ` (last trade on the IEX exchange); option quotes as of ${c.asOf ? when(c.asOf) : "an unknown time"}, from Alpaca's delayed feed` : c.asOf ? ` as of ${c.asOf} (Cboe's stamp)` : ""}. Contracts traded that session up to this read{c.source === "alpaca" ? ", among expiries in the next 45 days and strikes within 25% of the price" : ""}: calls {int(c.calls)}, puts {int(c.puts)}{c.partial ? " (the chain was too long to read whole, so both counts are low)" : ""}.
          {c.move
            ? ` The at-the-money straddle at ${c.move.strike} for ${c.move.expiry} costs ${c.move.straddle.toFixed(2)} (call mid plus put mid), about ${pc(c.move.move)} of the price.`
            : " No implied move: the nearest monthly expiry had no two-sided at-the-money quote."}
        </p>
        {c.largest.length ? (
          <div className="mt-2 overflow-x-auto">
            <table className="w-full min-w-[30rem] text-sm">
              <thead>
                <tr className="text-left text-xs uppercase tracking-wider text-muted">
                  <th className="py-1 pr-3 font-medium">Contract</th>
                  <th className="py-1 pr-3 text-right font-medium">Volume</th>
                  <th className="py-1 pr-3 text-right font-medium">Open interest</th>
                  <th className="py-1 pr-3 text-right font-medium">Volume vs open interest</th>
                  <th className="py-1 text-right font-medium">Implied vol.</th>
                </tr>
              </thead>
              <tbody>
                {c.largest.map((t) => (
                  <tr key={t.id} className="border-t border-border">
                    <td className="py-1.5 pr-3 font-mono">{t.expiry} {t.strike} {t.type === "C" ? "call" : "put"}</td>
                    <td className="py-1.5 pr-3 text-right font-mono">{int(t.volume)}</td>
                    <td className="py-1.5 pr-3 text-right font-mono">{t.openInterest != null ? int(t.openInterest) : "n/a"}</td>
                    <td className="py-1.5 pr-3 text-right font-mono">{t.volOi != null ? `${t.volOi.toFixed(1)}x` : "n/a"}</td>
                    <td className="py-1.5 text-right font-mono">{t.iv != null ? pc(t.iv, 0) : "n/a"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="mt-1 text-xs text-muted">Volume above open interest means more traded today than was open at yesterday's close; it does not say who bought or sold.</p>
          </div>
        ) : (
          <p className="mt-2 text-sm text-muted">No contract has traded yet in this read.</p>
        )}
      </div>
    </details>
  );
}

function ArmLine({ t, label }: { t: ArmTally; label: string }) {
  return (
    <div className="rounded-lg border border-border p-3">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h4 className="text-sm font-semibold">{label}</h4>
        <Pill tone={t.status === "PASS" ? "up" : "muted"} dot>{STATUS_WORDS[t.status]}</Pill>
      </div>
      <p className="mt-1 text-sm">
        {t.graded
          ? <>Of {int(t.graded)} graded flags over {t.sessions} sessions{t.decidedThrough ? ` (flags up to ${t.decidedThrough}, the decision set)` : ""}, the 5-session return minus the same-day average of all optionable stocks averaged <span className="font-mono">{signed(t.meanExcess)}</span>{t.t != null ? <> ({t.t.toFixed(1)} standard errors)</> : null}. <span className="font-mono">{pc(t.beatBase)}</span> beat that average and <span className="font-mono">{pc(t.rose)}</span> rose at all.</>
          : t.written
            ? `${int(t.written)} flags written down; none is old enough to grade yet (each is graded 5 sessions later).`
            : "No flags written down yet."}
      </p>
      <p className="mt-1 text-xs text-muted">
        {t.note}.{t.earningsKnown ? ` ${pc(t.earningsShare)} of the flags with a known date fell on an earnings day.` : t.graded ? " Whether flags fell on earnings days is not known." : ""}
        {t.placeboPassShare != null ? ` Random picks passed ${pc(t.placeboPassShare, 0)} of the time (must be ${pc(OPTIONS_RULE.placeboMaxPass, 0)} or less).` : ""}
        {t.missingFlagShare != null || t.missingBaseShare != null ? ` No price: ${pc(t.missingFlagShare)} of flags, ${pc(t.missingBaseShare)} of the same-day stocks (more than ${pc(OPTIONS_RULE.maxMissing, 0)} voids the test).` : ""}
      </p>
    </div>
  );
}

/** The Options page: the latest OCC day's unusual and most active stocks, a few delayed chains, and the forward test's tally. No advice. */
export function OptionsActivity() {
  const fetchBoard = useServerFn(loadOptions);
  const [load, setLoad] = useState<OptionsLoad | null | undefined>(undefined);
  useEffect(() => {
    let alive = true;
    fetchBoard()
      .then((l) => alive && setLoad(l))
      .catch(() => alive && setLoad(null));
    return () => {
      alive = false;
    };
  }, [fetchBoard]);
  const data = load?.board ?? null;
  const board = data?.board ?? null;
  const unusualStocks = useMemo(() => (board?.unusual ?? []).filter((r) => r.stock), [board]);
  // Funds, indexes and anything else not on the site's list of common stocks: unusual by the same arithmetic, shown apart.
  const unusualOthers = useMemo(() => (board?.unusual ?? []).filter((r) => !r.stock), [board]);
  const refused = data ? Object.entries(data.refusals) : [];

  return (
    <div className="space-y-4">
      <div className="rounded-xl border border-border bg-surface p-4">
        <h2 className="text-lg font-semibold">Options activity</h2>
        <p className="mt-1 text-sm text-muted">Stocks whose options traded far more than usual, and the most active, from the latest trading day.</p>
        {load === null && <p className="mt-3 text-sm text-muted">The page did not load.</p>}
        {load && !data && <p className="mt-3 text-sm text-muted">No options record on this host: {load.unavailable}</p>}
        <Fold summary="How this works" hint="data, definitions and limits" className="mt-3" inset>
        <p className="text-sm text-muted">
          How many option contracts traded on each US stock, how many were calls against puts, and which stocks traded far more than their own usual. "Unusual" here means at least {OPTIONS_RULE.multiple} times the stock's own average over its last {OPTIONS_RULE.priorSessions} recorded sessions, with at least {OPTIONS_RULE.minSessions} sessions on record and at least {int(OPTIONS_RULE.minContracts)} contracts. Mostly calls means {pc(OPTIONS_RULE.callHeavy, 0)} or more of the contracts were calls; mostly puts, {pc(OPTIONS_RULE.putHeavy, 0)} or less.
        </p>
        {data && (
          <p className="mt-3 text-sm">
            {board
              ? <>Volumes are from the <span className="font-semibold">{board.day}</span> session, end of day, from OCC (the options clearing house), read {when(board.fetchedAt)}. {int(board.underlyings)} underlyings traded; each is compared with {board.priorDays} earlier recorded session{board.priorDays === 1 ? "" : "s"}. This site has {int(data.storedDays)} session{data.storedDays === 1 ? "" : "s"} of OCC volumes stored in all.</>
              : "No day has been read from OCC yet."}
            {board && board.priorDays < OPTIONS_RULE.minSessions ? ` Nothing can be called unusual until ${OPTIONS_RULE.minSessions} sessions are on record.` : ""}
          </p>
        )}
        <ul className="mt-3 list-disc space-y-1 pl-4 text-sm">
          <li>This is end-of-day data (and, in the folds below, chains 15 minutes delayed), not live flow.</li>
          <li>OCC counts both sides of every trade; the contracts shown are half of that. Contracts on adjusted products (after splits or mergers) are left out.</li>
          <li>Heavy call volume is often hedging, or traders selling calls, not a bet on a rise. The figures do not say who bought and who sold.</li>
          <li>A forward test of whether unusual, one-sided days say anything about the next five sessions is written down; it has not decided anything.</li>
          <li>Nothing here is advice. The site places no trades.</li>
        </ul>
        {refused.length > 0 && (
          <p className="mt-2 text-xs text-muted">Stopped for good after a refusal: {refused.map(([host, r]) => `${host} (${r.status}, ${r.at.slice(0, 10)})`).join(", ")}.</p>
        )}
        </Fold>
      </div>
      {load === undefined && <p className="min-h-[100dvh] text-sm text-muted">Loading…</p>}

      {data && (
        <section className="rounded-xl border border-border bg-surface p-4">
          <h3 className="text-base font-semibold">Unusual{board ? ` on ${board.day}` : ""}</h3>
          <p className="mt-1 text-sm text-muted">US common stocks whose options traded at least {OPTIONS_RULE.multiple} times their own usual.</p>
          <StockTable rows={unusualStocks} label="unusual stocks" showMultiple empty={board ? "No stock was unusual on this day." : "No day read yet."} />
          {unusualOthers.length > 0 && (
            <Fold summary="Unusual funds, indexes and others" hint={`${unusualOthers.length} that are not common stocks on the site's list`} className="mt-3" inset>
              <p className="text-xs text-muted">
                These met the same "unusual" arithmetic but are funds, indexes or other symbols, not common stocks on the site's list. Options on funds and indexes are used heavily for hedging, so a busy day there says even less. They are not part of the forward test.
              </p>
              <StockTable rows={unusualOthers} label="unusual funds, indexes and others" showMultiple empty="None." />
            </Fold>
          )}
        </section>
      )}

      {data && (
        <section className="rounded-xl border border-border bg-surface p-4">
          <h3 className="text-base font-semibold">Most active</h3>
          <p className="mt-1 text-sm text-muted">The 100 underlyings with the most contracts traded, funds and indexes included.</p>
          <StockTable rows={board?.active ?? []} label="most active" showMultiple empty="No day read yet." />
        </section>
      )}

      {data && (
        <section className="rounded-xl border border-border bg-surface p-4">
          <h3 className="text-base font-semibold">Largest contracts and implied move</h3>
          <p className="mt-1 text-sm text-muted">The busiest contracts on a short watch list, and the size of move their prices imply.</p>
          <Fold summary="How this works" hint="source and timing" className="mt-3" inset>
          <p className="text-sm text-muted">For a short watch list, read at most once an hour in market hours from {data.alpaca.connected ? "Alpaca's free option feed (15 minutes late; it carries no open interest)" : "Cboe's delayed quotes (15 minutes late)"}.{!data.alpaca.connected ? " Alpaca is not connected: Cboe refuses this site, so nothing new arrives until the two Alpaca keys are added on the host." : data.alpaca.paused ? ` Alpaca turned down the last read (${data.alpaca.paused.status === 401 ? "it did not accept the keys" : data.alpaca.paused.status === 403 ? "the plan does not cover it" : "too many requests"}), so reads are paused until ${when(data.alpaca.paused.until)}.` : ""} The implied move is what the nearest monthly at-the-money straddle costs, as a share of the price: the size of move the options price in, either way.</p>
          </Fold>
          {data.chains.length ? (
            <div className="mt-3 space-y-2">{data.chains.map((c) => <ChainFold key={c.symbol} c={c} />)}</div>
          ) : (
            <p className="mt-3 text-sm text-muted">No chain has been read yet.</p>
          )}
        </section>
      )}

      {data && (
        <section className="rounded-xl border border-border bg-surface p-4">
          <h3 className="text-base font-semibold">Does "unusual" mean anything? The forward test</h3>
          <Fold summary="How this test works" hint="registered rules and timing" className="mt-2" inset>
          <p className="text-sm text-muted">
            {data.registeredOn
              ? `Registered ${data.registeredOn}. `
              : "Written down but not started: nothing is recorded for it until it is registered. "}
            After each close, unusual stocks that were mostly calls (or mostly puts) are written down before anything is known. Five sessions later each is compared with the average of all optionable stocks the same day. Each side is decided once: at {OPTIONS_RULE.minFlags} graded flags over {OPTIONS_RULE.minFlagSessions} sessions, or with every flag up to {OPTIONS_RULE.endDate}, and needs {OPTIONS_RULE.bar} standard errors to pass. A pass would only mean the pattern held here; it is not advice.
            {data.registeredOn && data.skippedDays ? ` ${data.skippedDays} session${data.skippedDays === 1 ? " was" : "s were"} skipped because OCC's file came after the next open.` : ""}
          </p>
          </Fold>
          <div className="mt-3 grid gap-2 sm:grid-cols-2">
            {data.arms.map((t) => <ArmLine key={t.arm} t={t} label={t.arm === "call" ? "Unusual and mostly calls: higher after?" : "Unusual and mostly puts: lower after?"} />)}
          </div>
          <FlagsFold flags={data.flags} stored={data.flagsStored} />
        </section>
      )}
    </div>
  );
}
