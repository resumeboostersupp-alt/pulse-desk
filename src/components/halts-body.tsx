import { useEffect, useState } from "react";
import { useShowFirst } from "@/components/ui/show-first";
import { FIRST_ROWS } from "@/lib/show-first";
import { useServerFn } from "@tanstack/react-start";
import { loadHaltsBoard, type HaltRow, type HaltsLoad } from "@/lib/halts.functions";
import { clockWords, dayWords, reasonWords, type HaltGroup } from "@/lib/halts";
import { Pill } from "@/components/ui/pill";
import { Fold } from "@/components/ui/fold";
import { usePhoneRows } from "@/components/ui/phone-list";

/** The feed's reason codes fall into these rough groups; the words are this site's, not the exchange's. */
const GROUP_WORDS: Record<HaltGroup, string> = {
  pause: "automatic pauses after a sharp price move",
  news: "waiting on company news",
  regulator: "ordered by an exchange or regulator",
  "market-wide": "market-wide stops",
  listing: "to do with the stock's listing",
  restart: "restart notices",
  other: "other or no reason given",
};
const GROUP_ORDER: HaltGroup[] = ["pause", "news", "regulator", "market-wide", "listing", "restart", "other"];
const groupLine = (groups: Partial<Record<HaltGroup, number>>) =>
  GROUP_ORDER.filter((g) => (groups[g] ?? 0) > 0)
    .map((g) => `${groups[g]} ${GROUP_WORDS[g]}`)
    .join("; ");
const usd = (x: number) => `$${x.toFixed(x < 2 ? 4 : 2)}`;

type HaltHistoryDay = NonNullable<HaltsLoad["board"]>["history"][number];

/** One stored day of the 60-day record. Its rows are only drawn once the day is opened. */
function HistoryDay({ d, year }: { d: HaltHistoryDay; year: string | undefined }) {
  const [open, setOpen] = useState(false);
  return (
    <Fold summary={dayWords(d.day, year)} hint={`${d.halts} halt${d.halts === 1 ? "" : "s"} in ${d.stocks} stock${d.stocks === 1 ? "" : "s"}${d.onList ? `, ${d.onList} on the site's list` : ""}`} open={open} onToggle={setOpen} className="border-t border-border">
      <p className="text-xs text-muted">{groupLine(d.groups) || "No halts."}.</p>
      {open && (
        <div className="mt-2 overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="text-left text-muted">
                <th className="py-1 pr-3 font-medium">Stopped at</th>
                <th className="py-1 pr-3 font-medium">Stock</th>
                <th className="py-1 pr-3 font-medium">Why, in plain words</th>
                <th className="py-1 font-medium">Restart posted</th>
              </tr>
            </thead>
            <tbody>
              {d.rows.map((r, k) => (
                <tr key={`${r.symbol}-${r.time}-${k}`} className="border-t border-border align-top">
                  <td className="whitespace-nowrap py-1 pr-3 font-mono">{clockWords(r.time)}</td>
                  <td className="py-1 pr-3 font-mono">
                    {r.symbol}
                    {r.onList && <span className="ml-1 font-sans text-muted">(on the site's list)</span>}
                  </td>
                  <td className="py-1 pr-3">
                    {reasonWords(r.code)} <span className="text-muted">(code {r.code || "blank"})</span>
                    {r.threshold != null && <span className="block text-muted">Pause price from the exchange: {usd(r.threshold)}</span>}
                  </td>
                  <td className="py-1 text-muted">
                    {r.restartDate == null
                      ? "None posted when last read"
                      : r.code.trim().toUpperCase() === "D"
                        ? `Takes effect ${dayWords(r.restartDate, year)}; not a restart`
                        : `${r.restartTime ? clockWords(r.restartTime) : "No time given"}${r.restartDate !== d.day ? ` on ${dayWords(r.restartDate, year)}` : ""}`}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Fold>
  );
}

// New York time, like every other time in this section (the halt and restart times come from the feed in New York time).
const when = (iso: string) => new Date(iso).toLocaleString("en-US", { timeZone: "America/New_York", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

function HaltTable({ rows: all, showDay }: { rows: HaltRow[]; showDay: boolean }) {
  // tabs16: the first 25 halts and "Show all N" (a 108-halt day made the Premarket page 40,000 px tall on a phone).
  const { shown: rows, more } = useShowFirst(all, FIRST_ROWS, "halts");
  // tabs31: on a phone each halt wraps to about 450 px, so 25 of them made Screener › Premarket 17,514 px tall during a
  // busy session (6,960 at 14:28 UTC, before most of the day's halts); a phone starts with eight.
  const phone = usePhoneRows(8, rows.length, "halts shown here");
  return (
    <div className="mt-3 overflow-x-auto">
      <table className="w-full text-sm">
        <thead>
          <tr className="text-left text-xs uppercase tracking-wider text-muted">
            <th className="py-1 pr-3 font-medium">Stopped at</th>
            <th className="py-1 pr-3 font-medium">Stock</th>
            <th className="py-1 pr-3 font-medium">Why, in plain words</th>
            <th className="py-1 pr-3 font-medium">Restart</th>
            <th className="py-1 font-medium">Seen here</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((h, i) => (
            <tr key={`${h.symbol}|${h.haltDate}T${h.haltTime}`} className={`border-t border-border align-top ${phone.rowClass(i)}`}>
              <td className="py-1.5 pr-3 font-mono whitespace-nowrap">{showDay ? `${h.haltDate} ` : ""}{clockWords(h.haltTime)}</td>
              <td className="py-1.5 pr-3">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono font-semibold">{h.symbol}</span>
                  {h.inUniverse && <Pill tone="accent" dot title="This stock is on the site's own stock list.">On the site's list</Pill>}
                </div>
                <div className="text-xs text-muted">{h.name}{h.market ? ` · ${h.market}` : ""}</div>
              </td>
              <td className="py-1.5 pr-3">
                {h.words.charAt(0).toUpperCase() + h.words.slice(1)}.
                <span className="ml-1 text-xs text-muted">(code {h.code || "blank"})</span>
                {h.pauseThreshold != null && Number.isFinite(h.pauseThreshold) && (
                  <span className="block text-xs text-muted" title="The price the exchange published with this pause: the edge of the band the stock was allowed to trade in when it was paused.">
                    Pause price from the exchange: {usd(h.pauseThreshold)}
                  </span>
                )}
              </td>
              <td className="py-1.5 pr-3 text-xs">
                {h.restart}
                {h.resumptionFirstSeen && <span className="block text-muted">Restart time first seen here {when(h.resumptionFirstSeen)}.</span>}
              </td>
              <td className="py-1.5 text-xs text-muted whitespace-nowrap" title="When this site first read the halt from the feed. It never changes.">{when(h.firstSeen)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {phone.more}
      {phone.more ? <div className="max-sm:hidden">{more}</div> : more}
    </div>
  );
}

/** Today's trading halts and pauses in US-listed stocks, newest first, from Nasdaq Trader's public feed. */
export function Halts() {
  const fetchBoard = useServerFn(loadHaltsBoard);
  const [load, setLoad] = useState<HaltsLoad | null | undefined>(undefined);
  useEffect(() => {
    let alive = true;
    fetchBoard()
      .then((l) => alive && setLoad(l))
      .catch(() => alive && setLoad(null));
    return () => {
      alive = false;
    };
  }, [fetchBoard]);
  const board = load?.board ?? null;
  // Count stocks, not halts: one stock can be paused several times in a day.
  const stocks = board ? new Set(board.halts.map((h) => h.symbol)).size : 0;
  const onList = board ? new Set(board.halts.filter((h) => h.inUniverse).map((h) => h.symbol)).size : 0;
  const year = board?.day?.slice(0, 4);

  return (
    <section className="rounded-xl border border-border bg-surface p-4">
      <h2 className="text-lg font-semibold">Trading halts</h2>
      <p className="mt-1 text-sm text-muted">
        A trading halt is when an exchange stops trading in a stock for a while. Most are short automatic pauses after a sharp price move. Others wait for company news to come out, or are ordered for regulatory reasons. Times are New York time.
      </p>
      {load === undefined && <p className="mt-3 text-sm text-muted">Loading…</p>}
      {load === null && <p className="mt-3 text-sm text-muted">The page did not load.</p>}
      {load && !board && <p className="mt-3 text-sm text-muted">The halts record could not be read here: {load.unavailable}</p>}
      {board && (
        <>
          <p className="mt-3 text-sm">
            {board.lastRead ? <>Last read from Nasdaq Trader's halts feed {when(board.lastRead.at)}, when it listed {board.lastRead.items} halts{board.lastRead.pubDate ? <> (the feed's own stamp: {when(board.lastRead.pubDate)})</> : null}.</> : "The halts feed has not been read yet."}{" "}
            {board.day ? (
              <>
                {board.isToday ? "Today" : `On ${dayWords(board.day, year)}`} this site has recorded {board.halts.length === 1 ? "one halt" : `${board.halts.length} halts`} in {stocks === 1 ? "one stock" : `${stocks} stocks`}
                {onList ? `, ${onList === 1 ? "one" : onList} of them on the site's own stock list` : ""}.
              </>
            ) : (
              "No halts are stored from the past week."
            )}
          </p>
          {board.halts.length > 0 && (
            <p className="mt-2 text-sm text-muted">
              By kind: {groupLine(board.halts.reduce<Partial<Record<HaltGroup, number>>>((m, h) => ({ ...m, [h.group]: (m[h.group] ?? 0) + 1 }), {}))}.
            </p>
          )}
          {board.paused && (
            <p className="mt-2 text-sm text-muted">
              Reading is paused. On {when(board.paused.at)} the feed {board.paused.why}, so this site stopped asking. Nothing new will arrive until the owner clears the pause.
            </p>
          )}
          {board.day && !board.isToday && board.halts.length > 0 && <p className="mt-2 text-sm text-muted">Nothing is stored for today yet, so this shows the latest day that has halts.</p>}
          {board.halts.length > 0 && <HaltTable rows={board.halts} showDay={false} />}
          {board.stillHalted.length > 0 && (
            <>
              <h3 className="mt-4 text-base font-semibold">Still stopped from earlier days</h3>
              <p className="mt-1 text-sm text-muted">These halts started before {board.day ? dayWords(board.day, year) : "today"}, and the feed still listed them with no restart time when this site last read it. Some have lasted years.</p>
              <HaltTable rows={board.stillHalted} showDay />
            </>
          )}
          {board.history.length > 0 && (
            <Fold summary="Every stored halt, day by day" hint={`${board.history.reduce((n, d) => n + d.halts, 0).toLocaleString("en-US")} halts over ${board.history.length} day${board.history.length === 1 ? "" : "s"}`} className="mt-4" inset>
              <p className="text-xs text-muted">
                The halts this site has stored from the last 60 days, by the New York day each started. Open a day to list them.{board.historyCapped ? " There are more stored halts than one page carries, so the oldest days may be missing or incomplete." : ""} This is a record of what the feed listed; nobody here has checked what stocks do after a halt.
              </p>
              <div className="mt-2">
                {board.history.map((d) => (
                  <HistoryDay key={d.day} d={d} year={year} />
                ))}
              </div>
            </Fold>
          )}
          <ul className="mt-3 list-disc space-y-1 pl-4 text-xs text-muted">
            <li>The feed lists the current day's halts and any halt not yet lifted. This site reads it at most every five minutes during the trading day, so a short pause can start and end between two reads and be missed.</li>
            <li>"Seen here" is when this site first read each halt. The halt time comes from the exchange. The site keeps each halt for 60 days{board.recordSince ? `, and its record starts on ${dayWords(board.recordSince)}` : ""}.</li>
            <li>The reasons are Nasdaq's own published codes, put into everyday words. Nobody here has checked what stocks do after a halt, so this list says nothing about where a price will go. It is not advice.</li>
            {board.lastNote && <li>The collector's own note from its last read: "{board.lastNote}".</li>}
          </ul>
        </>
      )}
    </section>
  );
}
