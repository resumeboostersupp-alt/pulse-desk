import { useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { loadGapLog } from "@/lib/bets.functions";
import { atStake, cashEarned } from "@/lib/gap-math";
import { checkEveryWords, oneMissEnds } from "@/lib/e2e7/check-cadence";
import { freshGaps, parseSeen } from "@/lib/e2e8/alert-seen";
import { closeRuleWords } from "@/lib/e2e8/spell-rule";
import type { BetGaps, CrossGap, GapLog } from "@/lib/bets.server";
import { Fold } from "@/components/ui/fold";

const VENUE: Record<string, string> = { kalshi: "Kalshi", polymarket: "Polymarket" };
const cents = (x: number | null) => (x == null ? "—" : `${(x * 100).toFixed(x < 0.1 || x > 0.9 ? 1 : 0)}¢`);
const amount = (venue: string, x: number) => (x >= 1e6 ? `${(x / 1e6).toFixed(1)}M` : x >= 1e3 ? `${(x / 1e3).toFixed(0)}K` : x.toFixed(0)) + (venue === "polymarket" ? " $" : " contracts");
const money = (x: number) => `$${Math.abs(x) >= 100 ? Math.round(x).toLocaleString("en-US") : x.toFixed(2)}`;
const lasted = (minutes: number) => (minutes < 90 ? `${Math.max(1, Math.round(minutes))} min` : minutes < 2880 ? `${(minutes / 60).toFixed(minutes < 600 ? 1 : 0)} hours` : `${Math.round(minutes / 1440)} days`);

/** A day's trading in the exchange's own units, or "–" when it is not on record. */
const vol = (venue: string, x: unknown) => (typeof x === "number" && Number.isFinite(x) ? amount(venue, x) : "–");
/** A stored time on the visitor's clock. */
const stamp = (iso: string | null | undefined) => {
  const t = iso ? Date.parse(iso) : NaN;
  return Number.isFinite(t) ? new Date(t).toLocaleString([], { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" }) : iso || "–";
};
/** The regular check's own names for the kinds of gap it writes down, in plain words. */
const KIND: Record<string, string> = { cross: "Across the two exchanges", ladder: "Ladder out of order", field: "Bids over $1" };

const ALERT_KEY ="pulse-desk-gap-alert";
const SEEN_KEY = "pulse-desk-gap-seen";

/** What a pair is really worth for the money chosen: dollars in, dollars locked in, and what cash would have earned on the same dollars. */
function worth(gap: CrossGap, stake: number | null, rate: number | null) {
  const walk = gap.live?.walk;
  // A pair set aside as not one bet locks in nothing, so it adds nothing to what can be locked in.
  if (gap.differs || gap.unsure || !walk || !(walk.pairs > 0)) return null;
  const at = stake != null ? atStake(walk.steps, stake) : { pairs: walk.pairs, outlay: walk.outlay, profit: walk.profit };
  // audit20: the walk may now start with a stretch eaten by Kalshi's round-up that the pairs behind it pay for; a stake
  // that stops inside it locks in nothing.
  if (!(at.pairs > 0) || !(at.profit > 0)) return null;
  const cash = rate != null && gap.years != null ? cashEarned(at.outlay, rate, gap.years) : null;
  return { ...at, cash, capped: stake != null && stake > walk.outlay };
}

/**
 * Prices that cannot both be right, with everything between the quote and the payout taken off: both exchanges'
 * fees, the shares that really stand at each price, and what the money would earn in cash meanwhile.
 */
export function BetGapsPanel({ only, gaps, open, onToggle, onReload }: { only?: string; gaps: BetGaps | null | undefined; open: boolean; onToggle: () => void; onReload: () => void }) {
  const [stakeText, setStakeText] = useState("");
  const stake = Number(stakeText) > 0 ? Number(stakeText) : null;
  const [alert, setAlert] = useState<{ on: boolean; min: number }>({ on: false, min: 5 });
  const [alertNote, setAlertNote] = useState("");
  const fetchLog = useServerFn(loadGapLog);
  useEffect(() => {
    try {
      const saved = JSON.parse(window.localStorage.getItem(ALERT_KEY) ?? "null") as { on?: boolean; min?: number } | null;
      if (saved) setAlert({ on: saved.on === true && typeof Notification !== "undefined" && Notification.permission === "granted", min: Number(saved.min) > 0 ? Number(saved.min) : 5 });
    } catch { /* a private window keeps no setting */ }
  }, []);
  const keep = (next: { on: boolean; min: number }) => {
    setAlert(next);
    try {
      window.localStorage.setItem(ALERT_KEY, JSON.stringify(next));
    } catch { /* not kept past this visit */ }
  };
  // While this page is open and alerts are on, the written-down record is read every five minutes. A gap whose
  // present spell this browser has not seen, worth at least the chosen dollars, raises one notification.
  useEffect(() => {
    if (!alert.on) return;
    const look = (quiet: boolean) =>
      fetchLog()
        .then((log: GapLog | null) => {
          if (!log) return;
          // e2e8: a gap this browser saw is kept for a day after it was last open, so one missed check never alerts twice.
          const now = Date.now();
          let raw: string | null = null;
          try {
            raw = window.localStorage.getItem(SEEN_KEY);
          } catch { /* start again */ }
          const { fresh, next } = freshGaps(parseSeen(raw, now), log.rows, alert.min, now);
          try {
            window.localStorage.setItem(SEEN_KEY, JSON.stringify(next));
          } catch { /* it will alert again next time */ }
          if (quiet || !fresh.length || typeof Notification === "undefined" || Notification.permission !== "granted") return;
          const top = fresh.sort((a, b) => b.profit - a.profit)[0];
          new Notification(fresh.length > 1 ? `Pulse Desk: ${fresh.length} price gaps opened` : "Pulse Desk: a price gap opened", { body: `${top.label}: ${money(top.profit)} under what one side pays, on ${money(top.outlay)}, at the last check. Read both rules: it locks in money only if both sides are one bet. It may already be gone.` });
        })
        .catch(() => undefined);
    // The first look only notes what is already open, so switching alerts on does not announce old gaps.
    look(window.localStorage.getItem(SEEN_KEY) == null);
    const timer = window.setInterval(() => look(false), 300000);
    return () => window.clearInterval(timer);
  }, [alert.on, alert.min, fetchLog]);
  const turnOn = async () => {
    if (typeof Notification === "undefined") return setAlertNote("This browser cannot show notifications.");
    const answer = Notification.permission === "granted" ? "granted" : await Notification.requestPermission();
    if (answer !== "granted") return setAlertNote("Notifications are blocked for this site in your browser, so no alert can be shown.");
    setAlertNote("");
    keep({ ...alert, on: true });
  };

  const rate = gaps?.cash?.rate ?? null;
  const cross = gaps?.cross ?? [];
  const valued = cross.map((gap) => ({ gap, w: worth(gap, stake, rate) }));
  const paying = valued.filter((row) => row.w && row.w.profit > 0);
  const beating = paying.filter((row) => row.w?.cash != null && row.w.profit > row.w.cash);
  const total = paying.reduce((sum, row) => sum + (row.w?.profit ?? 0), 0);
  const log = gaps?.log ?? null;
  const logRows = Array.isArray(log?.rows) ? log.rows : [];
  const ladders = (gaps?.ladders ?? []).filter((gap) => !only || gap.venue === only);
  const fields = (gaps?.fields ?? []).filter((field) => !only || field.venue === only);

  return (
    <div id="bet-gaps" className="mt-3 min-w-0 scroll-mt-20 overflow-hidden rounded-xl border border-primary/40 bg-bg">
      <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
        <div>
          <p className="text-xs uppercase tracking-wider text-muted">Prices that are provably wrong</p>
          <p className="mt-0.5 text-sm">Where two prices cannot both be right, and what each is worth after both exchanges' fees, the shares really on offer, and what cash would earn meanwhile.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          {open && (
            <button type="button" onClick={onReload} disabled={gaps === undefined} className="min-h-11 rounded-md border border-border px-3 py-1.5 text-sm hover:bg-surface-2 disabled:opacity-50">
              Check again now
            </button>
          )}
          <button type="button" onClick={onToggle} aria-expanded={open} className="min-h-11 rounded-md border border-primary px-3 py-1.5 text-sm text-primary hover:bg-surface-2">
            {open ? "Hide the list" : "Show the list"}
          </button>
        </div>
      </div>
      {open && gaps === undefined && <p className="border-t border-border px-4 py-3 text-sm text-muted">Asking both exchanges for their order books…</p>}
      {open && gaps === null && <p className="border-t border-border px-4 py-3 text-sm text-down">The comparison did not load: the database or the exchanges did not answer in time. "Check again now" asks once more.</p>}
      {open && gaps && (
        <div className="border-t border-border">
          <div className="grid gap-3 px-4 py-3 sm:grid-cols-3">
            <div className="rounded-lg border border-border px-3 py-2">
              <p className="text-xs uppercase tracking-wider text-muted">Pay after both fees, now</p>
              <p className="mt-0.5 font-mono text-lg">{gaps.liveChecked ? paying.length : "—"} <span className="font-sans text-xs text-muted">of {gaps.liveChecked} pairs checked</span></p>
              <p className="text-xs text-muted">{paying.length ? `${money(total)} in all${stake != null ? `, at up to ${money(stake)} each` : ", buying everything on offer"}` : gaps.liveChecked ? "No pair confirmed as one bet pays at this moment." : gaps.liveNote || "The live check did not run."}</p>
            </div>
            <div className="rounded-lg border border-border px-3 py-2">
              <p className="text-xs uppercase tracking-wider text-muted">Of those, beat cash</p>
              <p className="mt-0.5 font-mono text-lg">{rate != null && gaps.liveChecked ? beating.length : "—"}</p>
              <p className="text-xs text-muted">{gaps.cash ? `Cash is the ${(gaps.cash.rate * 100).toFixed(2)}% a year the US Treasury pays on its bills (its own figure for ${gaps.cash.asOf}).` : "The Treasury's bill rate could not be read, so no comparison with cash is made."}</p>
            </div>
            <div className="rounded-lg border border-border px-3 py-2">
              <p className="text-xs uppercase tracking-wider text-muted">How long gaps last</p>
              <p className="mt-0.5 font-mono text-lg">{log && log.closedMedianMinutes != null ? lasted(log.closedMedianMinutes) : "—"}</p>
              <p className="text-xs text-muted">{log && log.closed ? `The middle one of ${log.closed} that closed in the last week. ${log.checks} checks were written down, ${checkEveryWords(log.checks)}${log.ruleSince || oneMissEnds(log.checks) ? `; ${closeRuleWords(log.ruleSince, Date.now())}` : ""}.` : `Too soon to say. The check has been written down ${log?.checks ?? 0} time${log?.checks === 1 ? "" : "s"}; it runs about every half hour.`}</p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-x-5 gap-y-2 border-t border-border px-4 py-3 text-sm">
            <label className="flex items-center gap-2">
              Money to put into each: $
              <input inputMode="decimal" aria-label="Dollars to put into each pair" value={stakeText} onChange={(event) => setStakeText(event.target.value.replace(/[^0-9.]/g, ""))} placeholder="all on offer" className="min-h-11 w-28 rounded-md border border-border bg-bg px-2 py-1 font-mono text-base sm:text-sm" />
            </label>
            <span className="flex flex-wrap items-center gap-2">
              {alert.on ? (
                <>
                  <span className="text-up">Alerts on in this browser</span>
                  <label className="flex items-center gap-1 text-muted">
                    for gaps of at least $
                    <input inputMode="decimal" aria-label="Smallest gap to alert on, in dollars" value={alert.min} onChange={(event) => keep({ on: true, min: Number(event.target.value.replace(/[^0-9.]/g, "")) || 1 })} className="min-h-11 w-16 rounded-md border border-border bg-bg px-2 py-0.5 font-mono text-base sm:text-sm" />
                  </label>
                  <button type="button" onClick={() => keep({ ...alert, on: false })} className="inline-flex min-h-11 items-center px-2 text-primary hover:underline">Turn off</button>
                </>
              ) : (
                <button type="button" onClick={turnOn} className="min-h-11 rounded-md border border-border px-3 py-1 hover:bg-surface-2">Alert me when a new gap opens</button>
              )}
            </span>
            {alertNote && <span className="text-down">{alertNote}</span>}
          </div>
          <p className="border-t border-border px-4 py-3 text-xs text-muted">
            Read this first. Nothing tested on this site can say a price is wrong by judgement. What can be shown is arithmetic: if "yes" on one exchange and "no" on the other together cost less than the dollar the pair must pay, one of the two prices is off, provided both sides are the same bet. A pair the site cannot confirm as one bet says so and is not counted. {gaps.liveChecked ? `Pairs are found in the stored list (as of ${gaps.asOf ?? "the last refresh"} UTC) and were asked of both exchanges again at ${gaps.liveAt} UTC.` : `These are stored quotes as of ${gaps.asOf ?? "the last refresh"} UTC, hours old.`} What is not in any figure here: the seconds between your two orders, in which the second price can move and leave you holding one side; the cost of getting dollars onto Polymarket, which settles in a dollar-pegged token, and back; and tax. Alerts only work while this site is open in a tab, and a gap that raised one has often closed by the time you look. This site cannot place orders.
          </p>
          <div className="overflow-x-auto border-t border-border">
            <table className="w-full text-left text-sm">
              <thead className="text-xs uppercase tracking-wider text-muted">
                <tr>
                  <th className="px-4 py-2 font-medium">Same bet on both exchanges</th>
                  <th className="px-2 py-2 font-medium text-right">Buy "yes"</th>
                  <th className="px-2 py-2 font-medium text-right">Buy "no"</th>
                  <th className="px-2 py-2 font-medium text-right">One pair, after both fees</th>
                  <th className="px-2 py-2 font-medium text-right">{stake != null ? `With up to ${money(stake)}` : "Buying all that pays"}</th>
                  <th className="px-2 py-2 font-medium text-right">Against cash</th>
                  <th className="px-4 py-2 font-medium text-right">Open since</th>
                </tr>
              </thead>
              <tbody className="text-xs">
                {valued.map(({ gap, w }) => {
                  const live = gap.live;
                  const cheap = live?.cheap ?? gap.cheap;
                  const other = cheap === "kalshi" ? "polymarket" : "kalshi";
                  const yes = cheap === "kalshi" ? gap.kalshi : gap.polymarket;
                  const no = cheap === "kalshi" ? gap.polymarket : gap.kalshi;
                  const until = [gap.kalshi.closesAt, gap.polymarket.closesAt].filter(Boolean).sort().at(-1);
                  const there = !!w && w.profit > 0;
                  const beats = there && w.cash != null && w.profit > w.cash;
                  return (
                    <tr key={`${gap.ids.kalshi}|${gap.ids.polymarket}`} className={`border-t border-border align-top ${there ? "" : "text-muted"}`}>
                      <td className="px-4 py-1.5">
                        <span className="font-medium">{gap.outcome}</span> · {gap.question}
                        <span className="block text-xs text-muted">Polymarket calls it "{gap.polymarket.event}".</span>
                        <span className="block text-xs text-muted">
                          Traded in the last day: Kalshi {vol("kalshi", gap.kalshi.volumeDay)}, Polymarket {vol("polymarket", gap.polymarket.volumeDay)}. At the stored quotes, the gap after both fees as a yearly rate on the money tied up (price and fees) until the later close: {typeof gap.yearly === "number" && Number.isFinite(gap.yearly) ? `${gap.yearly >= 0 ? "+" : "−"}${Math.abs(gap.yearly * 100).toFixed(1)}% a year` : "–"}.
                        </span>
                        {gap.differs && <span className="block text-xs text-down">Set aside, not counted: {gap.differs}. If those dates decide the bet, buying both sides locks in nothing.</span>}
                        {!gap.differs && gap.unsure && <span className="block text-xs text-down">Not counted as a lock-in: {gap.unsure} Both sides could lose.</span>}
                        {there && gap.flags.map((flag) => (
                          <span key={flag} className="block text-xs text-down">Check: {flag}</span>
                        ))}
                        {(there || gap.differs || gap.unsure) && gap.rules && (
                          <details className="mt-0.5 text-xs text-muted">
                            <summary className="inline-flex min-h-11 cursor-pointer items-center text-primary">{gap.flags.length ? "Read both sets of rules" : "No difference caught by machine. Read both sets of rules"}</summary>
                            <p className="mt-1"><span className="font-medium text-fg">Kalshi:</span> {gap.rules.kalshi || "not published in its listing."}</p>
                            <p className="mt-1"><span className="font-medium text-fg">Polymarket:</span> {gap.rules.polymarket || "not published in its listing."}</p>
                          </details>
                        )}
                      </td>
                      <td className="px-2 py-1.5 font-mono text-right">
                        {yes.url ? <a href={yes.url} target="_blank" rel="noreferrer" className="text-primary hover:underline">{VENUE[cheap]}</a> : VENUE[cheap]} {live ? cents(live.yesAsk) : "—"}
                      </td>
                      <td className="px-2 py-1.5 font-mono text-right">
                        {no.url ? <a href={no.url} target="_blank" rel="noreferrer" className="text-primary hover:underline">{VENUE[other]}</a> : VENUE[other]} {live ? cents(live.noCost) : "—"}
                      </td>
                      {/* audit20 (owner 2026-12-24): one figure, a pair costed as one order a side of up to 100 contracts (the
                          board's), limited by the depth the walk finds; "eaten on one contract" is only the hover note. */}
                      <td className={`px-2 py-1.5 font-mono ${live && live.net > 0 && !gap.differs && !gap.unsure ? "text-up" : ""} text-right`} title={live && live.net > 0 && live.net1 != null && !(live.net1 > 0) && !gap.differs ? "Eaten by fees on one contract a side: Kalshi rounds each order's fee up to the cent." : undefined}>
                        {!live ? <span className="font-sans">could not be checked</span> : gap.differs ? <span className="font-sans text-muted">set aside</span> : live.net > 0 ? `+${(live.net * 100).toFixed(1)}¢` : live.gap > 0 ? <span className="font-sans">eaten by fees</span> : <span className="font-sans">gone: both now cost {((1 - live.gap) * 100).toFixed(1)}¢</span>}
                        {live && live.gap > 0 && !gap.differs && <span className="block font-sans text-xs text-muted">{(live.gap * 100).toFixed(1)}¢ gap less {(live.fees * 100).toFixed(1)}¢ fees a pair{live.contracts ? `, on ${live.contracts.toLocaleString("en-US")} as one order a side` : ""}</span>}
                      </td>
                      <td className="px-2 py-1.5 font-mono text-right">
                        {!live || !(live.gap > 0) || gap.differs || gap.unsure ? "—" : !w ? <span className="font-sans">{live.shares == null && !live.walk?.steps.length ? "size not published" : "under one pair pays"}</span> : (
                          <>
                            <span className="text-up">+{money(w.profit)}</span>
                            <span className="block font-sans text-xs text-muted">{w.pairs.toLocaleString("en-US")} pairs for {money(w.outlay)} put in{w.capped ? "; the books hold no more that pays" : ""}{live.walk?.deep ? "" : "; best prices only"}</span>
                          </>
                        )}
                      </td>
                      <td className="px-2 py-1.5 text-right">
                        {!there ? "—" : w.cash == null ? "not compared" : beats ? (
                          <>
                            <span className="font-mono text-up">+{money(w.profit - w.cash)}</span>
                            <span className="block text-xs text-muted">cash would earn {money(w.cash)} by {until ?? "the close"}</span>
                          </>
                        ) : (
                          <>
                            <span className="text-down">cash earns more</span>
                            <span className="block text-xs text-muted">{money(w.cash)} by {until ?? "the close"}, against {money(w.profit)}</span>
                          </>
                        )}
                      </td>
                      <td className="px-4 py-1.5 text-right">
                        {!there ? "—" : !gap.seen || gap.seen.checks <= 1 ? <span className="rounded bg-primary/15 px-1.5 py-0.5 text-xs text-primary">new at this check</span> : (
                          <>
                            {lasted((Date.now() - Date.parse(gap.seen.first)) / 60000)}
                            <span className="block text-xs text-muted">seen in {gap.seen.checks} checks running</span>
                          </>
                        )}
                      </td>
                    </tr>
                  );
                })}
                {!cross.length && (
                  <tr className="border-t border-border">
                    <td className="px-4 py-3 text-muted" colSpan={7}>No pair can be bought on both sides for under a dollar at the stored quotes.</td>
                  </tr>
                )}
              </tbody>
            </table>
            <p className="px-4 pb-3 pt-2 text-xs text-muted">
              {gaps.paired.toLocaleString("en-US")} bets were found on both exchanges with every word of the question and outcome agreeing; {gaps.gapped} showed a gap at the stored quotes{typeof gaps.netted === "number" && Number.isFinite(gaps.netted) ? ` (${gaps.netted} of them still after both fees on one contract)` : ""}{cross.length < gaps.gapped ? `, and the ${cross.length} largest were asked again live` : ""}.{gaps.tooWide ? ` ${gaps.tooWide} more pairs sit over 10¢ apart and are left out: two prices for one bet do not stand that far apart, so those are almost certainly different bets that share their words.` : ""} Fees are each exchange's own published rate for that question: Kalshi's is seven cents on the dollar of price times one less price, times its series' multiplier, rounded up to the cent on each order; Polymarket's is the rate in its listing, from nothing to five cents on the same measure. "Buying all that pays" walks down both order books a pair at a time and stops at the first pair that no longer pays after fees; for the dozen largest gaps Kalshi's whole book is read, and for the rest only its best price. "Against cash" compares the dollars locked in with what the same outlay would earn in Treasury bills until the later closing date: a cent locked in for two years is worth less than a savings account. The list is ordered by that difference. Games are left out because their prices move by the minute.{cross.some((gap) => gap.differs) ? ` ${cross.filter((gap) => gap.differs).length} listed pairs are set aside as not one bet: their two sets of rules name different last dates, so an event between the two dates would lose both sides.` : ""} Where no difference was caught, that is not proof the rules agree: only dates are compared by machine, and Kalshi may close many of these early. Read both before treating a pair as one bet. The yearly rate under each pair is the stored gap after both fees on one contract, spread over the wait; it leaves out the sizes on offer, so the live columns are the ones to read, and it is arithmetic, not a tested signal.
            </p>
          </div>
          <Fold summary="What the regular check last saw open" hint={log ? `${logRows.length} ${logRows.length === 1 ? "gap" : "gaps"}${log.lastAt ? `, at its last check` : ""}` : "record not read"} className="border-t border-border">
            {!log ? (
              <p className="text-muted">The record of the regular check could not be read.</p>
            ) : logRows.length === 0 ? (
              <p className="text-muted">No gap was open at the regular check's last look{log.lastAt ? ` (${stamp(log.lastAt)})` : ""}.</p>
            ) : (
              <>
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[32rem] text-left text-xs tabular-nums">
                    <thead className="text-muted">
                      <tr>
                        <th className="py-1 pr-2 font-normal">Gap</th>
                        <th className="py-1 pr-2 font-normal">Kind</th>
                        <th className="py-1 pr-2 font-normal">First seen</th>
                        <th className="py-1 pr-2 text-right font-normal">Open for</th>
                        <th className="py-1 pr-2 text-right font-normal">Checks</th>
                        <th className="py-1 pr-2 text-right font-normal">Left after fees</th>
                        <th className="py-1 pr-2 text-right font-normal">Put in</th>
                        <th className="py-1 font-normal">Beat cash?</th>
                      </tr>
                    </thead>
                    <tbody>
                      {logRows.map((row) => (
                        <tr key={`${row.key}-${row.first}`} className="border-t border-border align-top">
                          <td className="py-1 pr-2">{row.url ? <a href={row.url} target="_blank" rel="noreferrer" className="hover:text-primary hover:underline">{row.label || row.key}</a> : row.label || row.key}</td>
                          <td className="py-1 pr-2">{KIND[row.kind] ?? row.kind}</td>
                          <td className="py-1 pr-2" suppressHydrationWarning>{stamp(row.first)}</td>
                          <td className="py-1 pr-2 text-right">{typeof row.minutes === "number" && Number.isFinite(row.minutes) ? lasted(row.minutes) : "–"}</td>
                          <td className="py-1 pr-2 text-right">{typeof row.checks === "number" && Number.isFinite(row.checks) ? row.checks.toLocaleString("en-US") : "–"}</td>
                          <td className="py-1 pr-2 text-right">{typeof row.profit === "number" && Number.isFinite(row.profit) ? money(row.profit) : "–"}</td>
                          <td className="py-1 pr-2 text-right">{typeof row.outlay === "number" && Number.isFinite(row.outlay) ? money(row.outlay) : "–"}</td>
                          <td className="py-1">{row.beats === true ? "yes" : row.beats === false ? "no" : "–"}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <p className="mt-2 text-xs text-muted" suppressHydrationWarning>
                  Written down by the check that runs {checkEveryWords(log.checks)}, on both exchanges{log.lastAt ? `; its last look was ${stamp(log.lastAt)}` : ""}. "Open for" is the time from when the gap was first seen to that last look, and "Checks" is how many looks found it in this spell; it closes when two looks in a row miss it. The dollars are what the check worked out at the time; any of these may be gone now. Nothing here is asked of the exchanges anew.
                </p>
              </>
            )}
          </Fold>
          <div className="overflow-x-auto border-t border-border">
            <table className="w-full text-left text-sm">
              <thead className="text-xs uppercase tracking-wider text-muted">
                <tr>
                  <th className="px-4 py-2 font-medium">A harder outcome priced above an easier one</th>
                  <th className="px-2 py-2 font-medium text-right">Buy "yes" on the easier</th>
                  <th className="px-2 py-2 font-medium text-right">Buy "no" on the harder</th>
                  <th className="px-2 py-2 font-medium text-right">Gap now, after fees</th>
                  <th className="px-4 py-2 font-medium text-right">Pairs on offer</th>
                </tr>
              </thead>
              <tbody className="text-xs">
                {ladders.map((gap) => {
                  const live = gap.live;
                  // audit21 (owner yes 2026-12-24): one figure, as the cross list's: one order a side of the size on offer, at
                  // most 100 (live.contracts); the one-contract figure (net1) only as a hover note where it alone is eaten.
                  const net = live ? live.net : gap.net;
                  const net1 = live ? live.net1 : gap.net1;
                  const eaten1 = net != null && net > 0 && net1 != null && !(net1 > 0) ? "Eaten by fees on one contract a side: Kalshi rounds each order's fee up to the cent." : undefined;
                  const costed = live?.contracts ?? 100;
                  return (
                    <tr key={`${gap.venue}|${gap.easy.id}|${gap.hard.id}`} className={`border-t border-border ${net != null && net > 0 ? "" : "text-muted"}`}>
                      <td className="px-4 py-1.5">
                        {gap.url ? <a href={gap.url} target="_blank" rel="noreferrer" className="hover:text-primary hover:underline">{gap.event}</a> : gap.event}
                        <span className="ml-1 text-xs text-muted">{VENUE[gap.venue]}</span>
                        <span className="block text-xs text-muted">"{gap.easy.label}" happens whenever "{gap.hard.label}" does, so it cannot be worth less.</span>
                      </td>
                      <td className="px-2 py-1.5 font-mono text-right">{gap.easy.label} {cents(live ? live.easyAsk : gap.easy.ask)}{!live && <span className="block font-sans text-xs text-muted">stored</span>}</td>
                      <td className="px-2 py-1.5 font-mono text-right">{gap.hard.label} {live ? (live.hardBid == null ? "—" : cents(1 - live.hardBid)) : cents(1 - gap.hard.bid)}{!live && <span className="block font-sans text-xs text-muted">stored</span>}</td>
                      <td className={`px-2 py-1.5 font-mono ${net != null && net > 0 ? "text-up" : ""} text-right`}>
                        {!live ? <span className="font-sans" title={eaten1}>not checked live: {gap.net > 0 ? `+${(gap.net * 100).toFixed(1)}¢ stored` : "nothing after fees"}</span> : live.gap == null || live.gap <= 0 ? <span className="font-sans">gone</span> : live.net != null && live.net > 0 ? <span title={eaten1}>{`+${(live.net * 100).toFixed(1)}¢`}</span> : <span className="font-sans">eaten by fees</span>}
                      </td>
                      <td className="px-4 py-1.5 font-mono text-right">{live && live.net != null && live.net > 0 ? (live.shares == null ? <span className="font-sans">size not published</span> : live.shares < 1 ? <span className="font-sans">under one pair</span> : `${live.shares.toLocaleString("en-US")} (${live.shares > costed ? `${costed.toLocaleString("en-US")} lock in` : "locks in"} ${money(live.locked ?? Math.min(live.shares, costed) * live.net)})`) : "—"}</td>
                    </tr>
                  );
                })}
                {!ladders.length && (
                  <tr className="border-t border-border">
                    <td className="px-4 py-3 text-muted" colSpan={5}>No ladder has a harder outcome priced above an easier one.</td>
                  </tr>
                )}
              </tbody>
            </table>
            <p className="px-4 pb-3 pt-2 text-xs text-muted">
              {gaps.laddersChecked.toLocaleString("en-US")} ladders were checked, such as "above 90, above 100, above 110" or "by March, by June". On a ladder the easier outcome happens whenever the harder one does, so buying "yes" on the easier and "no" on the harder pays at least a dollar; where the two cost less than a dollar together, one of the prices is wrong. Only outcomes worded the same way but for the figure are compared. The fee is charged on both purchases, on either exchange, which eats most of these.
            </p>
          </div>
          <div className="overflow-x-auto border-t border-border">
            <table className="w-full text-left text-sm">
              <thead className="text-xs uppercase tracking-wider text-muted">
                <tr>
                  <th className="px-4 py-2 font-medium">One-winner question where the bids add to more than 100</th>
                  <th className="px-2 py-2 font-medium text-right">Outcomes</th>
                  <th className="px-2 py-2 font-medium text-right">Bids add to, now</th>
                  <th className="px-2 py-2 font-medium text-right">After fees, now</th>
                  <th className="px-4 py-2 font-medium text-right">Traded in the day</th>
                </tr>
              </thead>
              <tbody className="text-xs">
                {fields.map((field) => {
                  const live = field.live;
                  // audit17: where the depth is known, the figure is costed at the sets on offer (Kalshi rounds each order's fee once).
                  // audit21 (owner yes 2026-12-24): at most 100 sets a leg, as the cross list's figure (live.net is costed so).
                  const net = live ? live.net : field.net;
                  const net1 = live ? live.net1 : field.net1;
                  // kpm2-d: no money figure, and no green, until the shares behind the bids have been read.
                  const sized = live?.sets != null;
                  return (
                    <tr key={`${field.venue}|${field.event}`} className={`border-t border-border ${net > 0 ? "" : "text-muted"}`}>
                      <td className="px-4 py-1.5">
                        {field.url ? <a href={field.url} target="_blank" rel="noreferrer" className="hover:text-primary hover:underline">{field.event}</a> : field.event}
                        <span className="ml-1 text-xs text-muted">{VENUE[field.venue]}</span>
                      </td>
                      <td className="px-2 py-1.5 font-mono text-right">{live ? live.legs : field.outcomes}</td>
                      <td className="px-2 py-1.5 font-mono text-right">
                        {((live ? live.bids : field.bids) * 100).toFixed(1)}
                        {!live && <span className="block font-sans text-xs text-muted">stored, not checked live</span>}
                      </td>
                      <td className={`px-2 py-1.5 font-mono ${net > 0 && sized ? "text-up" : ""} text-right`}>
                        {net > 0 && !sized ? <span className="font-sans">over 100, size not known</span> : net > 0 ? `+${(net * 100).toFixed(1)}¢` : live && live.bids <= 1 ? <span className="font-sans">gone</span> : <span className="font-sans">eaten by fees</span>}
                        {net > 0 && sized && <span className="block font-sans text-xs text-muted" title={net1 != null && !(net1 > 0) ? "Eaten by fees on one set: Kalshi rounds each order's fee up to the cent." : undefined}>for {money(live ? live.outlay : field.outcomes - field.bids)} put in, betting against all {live ? live.legs : field.outcomes}{live?.sets != null ? `; ${live.sets.toLocaleString("en-US")} sets on offer` : ""}{live?.atSets && live.atSets.total > 0 ? `, ${money(live.atSets.total)} left on ${live.sets != null && live.sets > live.atSets.sets ? `${live.atSets.sets.toLocaleString("en-US")} of them` : "all of them"} after the fees` : ""}</span>}
                      </td>
                      <td className="px-4 py-1.5 font-mono text-right">{amount(field.venue, field.volumeDay)}</td>
                    </tr>
                  );
                })}
                {!fields.length && (
                  <tr className="border-t border-border">
                    <td className="px-4 py-3 text-muted" colSpan={5}>No one-winner question has bids that add to more than 100.</td>
                  </tr>
                )}
              </tbody>
            </table>
            <p className="px-4 pb-3 pt-2 text-xs text-muted">
              Only one outcome can win, so if the bids for all of them add to more than 100, betting against every one collects more than the one loss can cost. {gaps.fieldsChecked.toLocaleString("en-US")} one-winner questions were checked in the stored list and the dozen widest asked again live. The fee is charged on each outcome at that exchange's own rate, which eats most small gaps; the column shows what is left.
            </p>
          </div>
        </div>
      )}
    </div>
  );
}
