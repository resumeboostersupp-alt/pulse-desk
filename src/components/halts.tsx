import { useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { loadHaltsBoard, type HaltRow, type HaltsLoad } from "@/lib/halts.functions";
import { clockWords, dayWords } from "@/lib/halts";
import { Pill } from "@/components/ui/pill";

// New York time, like every other time in this section (the halt and restart times come from the feed in New York time).
const when = (iso: string) => new Date(iso).toLocaleString("en-US", { timeZone: "America/New_York", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

function HaltTable({ rows, showDay }: { rows: HaltRow[]; showDay: boolean }) {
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
          {rows.map((h) => (
            <tr key={`${h.symbol}|${h.haltDate}T${h.haltTime}`} className="border-t border-border align-top">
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
              </td>
              <td className="py-1.5 pr-3 text-xs">{h.restart}</td>
              <td className="py-1.5 text-xs text-muted whitespace-nowrap" title="When this site first read the halt from the feed. It never changes.">{when(h.firstSeen)}</td>
            </tr>
          ))}
        </tbody>
      </table>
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
            {board.lastRead ? <>Last read from Nasdaq Trader's halts feed {when(board.lastRead.at)}, when it listed {board.lastRead.items} halts.</> : "The halts feed has not been read yet."}{" "}
            {board.day ? (
              <>
                {board.isToday ? "Today" : `On ${dayWords(board.day, year)}`} this site has recorded {board.halts.length === 1 ? "one halt" : `${board.halts.length} halts`} in {stocks === 1 ? "one stock" : `${stocks} stocks`}
                {onList ? `, ${onList === 1 ? "one" : onList} of them on the site's own stock list` : ""}.
              </>
            ) : (
              "No halts are stored from the past week."
            )}
          </p>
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
          <ul className="mt-3 list-disc space-y-1 pl-4 text-xs text-muted">
            <li>The feed lists the current day's halts and any halt not yet lifted. This site reads it at most every five minutes during the trading day, so a short pause can start and end between two reads and be missed.</li>
            <li>"Seen here" is when this site first read each halt. The halt time comes from the exchange. The site keeps each halt for 60 days{board.recordSince ? `, and its record starts on ${dayWords(board.recordSince)}` : ""}.</li>
            <li>The reasons are Nasdaq's own published codes, put into everyday words. Nobody here has checked what stocks do after a halt, so this list says nothing about where a price will go. It is not advice.</li>
          </ul>
        </>
      )}
    </section>
  );
}
