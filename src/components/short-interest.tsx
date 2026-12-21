import { useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { loadShortInterestBoard, loadShortInterestNotes, type Reading, type ShortInterestResult } from "@/lib/short-interest.functions";
import { dayWord, FINRA_SI_PAGE, foreignNote, longDate, RISE_MIN_PREVIOUS, shares } from "@/lib/short-interest";
import { Panel, PanelHeader } from "@/components/ui/panel";
import { Pill } from "@/components/ui/pill";
import { Fold } from "@/components/ui/fold";
import { signedMinus } from "@/lib/signed-text";
import { lineageNote } from "@/lib/lineage";
import { ReadAt } from "@/components/ui/read-at";

const pct = (x: number | null) => (x == null ? "n/a" : `${signedMinus(x * 100, Math.abs(x) < 0.1 ? 1 : 0)}%`);

/** Fetch the short-interest notes for some symbols once; for a card beside a stock. */
export function useShortInterestNotes(symbols: readonly string[]): Record<string, string> | null {
  const fetchNotes = useServerFn(loadShortInterestNotes);
  const [notes, setNotes] = useState<Record<string, string> | null>(null);
  const key = [...symbols].sort().join(",");
  useEffect(() => {
    if (!key) return;
    let alive = true;
    fetchNotes({ data: { symbols: key.split(",") } })
      .then((n) => alive && setNotes(n))
      .catch(() => alive && setNotes({}));
    return () => {
      alive = false;
    };
  }, [fetchNotes, key]);
  return notes;
}

/** One stock's note, or nothing when there is none. */
export function ShortInterestNote({ symbol, notes }: { symbol: string; notes: Record<string, string> | null | undefined }) {
  const n = notes?.[symbol];
  return n ? <span className="block whitespace-normal text-xs text-muted">{n}</span> : null;
}

function Table({ rows, caption, kind }: { rows: Reading[]; caption: string; kind: "days" | "rise" }) {
  if (!rows.length) return <p className="px-4 py-3 text-sm text-muted sm:px-5">None to show for this date.</p>;
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <caption className="px-4 pt-3 text-left text-sm font-medium sm:px-5">{caption}</caption>
        <thead>
          <tr className="text-left text-xs text-muted">
            <th className="px-4 py-2 font-medium sm:pl-5">Stock</th>
            <th className="px-2 py-2 text-right font-medium">Shares short</th>
            <th className="px-2 py-2 text-right font-medium">Report before</th>
            <th className="px-2 py-2 text-right font-medium">Change</th>
            <th className="px-2 py-2 text-right font-medium">Shares traded on a usual day</th>
            <th className="px-4 py-2 text-right font-medium sm:pr-5">Days to cover</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.symbol} className="border-t border-border">
              <td className="px-4 py-2 sm:pl-5">
                <span className="font-medium">{r.symbol}</span>
                {r.name ? <span className="block max-w-[14rem] truncate text-xs text-muted">{r.name}</span> : null}
                {r.foreign ? <span className="block max-w-[14rem] text-xs text-muted" title={foreignNote(true) ?? undefined}>US venues only (files as a foreign company)</span> : null}
              </td>
              <td className="px-2 py-2 text-right tabular-nums">
                {shares(r.short)}
                {r.revised ? <span className="block text-xs text-muted">revised by FINRA</span> : null}
              </td>
              <td className="px-2 py-2 text-right tabular-nums">{r.previous == null ? "–" : shares(r.previous)}</td>
              <td className={`px-2 py-2 text-right tabular-nums ${kind === "rise" ? "font-medium" : ""}`}>{r.split ? "split" : pct(r.change)}</td>
              <td className="px-2 py-2 text-right tabular-nums">{r.adv == null ? "–" : shares(r.adv)}</td>
              <td className={`px-4 py-2 text-right tabular-nums sm:pr-5 ${kind === "days" ? "font-medium" : ""}`}>
                {r.daysToCover == null ? "n/a" : dayWord(r.daysToCover)}
                {r.daysToCoverBefore != null ? <span className="block text-xs text-muted">was {dayWord(r.daysToCoverBefore)}</span> : null}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** The short-interest section: highest days to cover and the biggest rises, for the newest fully read report. */
export function ShortInterestSection() {
  const fetchBoard = useServerFn(loadShortInterestBoard);
  const [result, setResult] = useState<ShortInterestResult | null | undefined>(undefined);
  useEffect(() => {
    let alive = true;
    fetchBoard()
      .then((r) => alive && setResult(r))
      .catch(() => alive && setResult(null));
    return () => {
      alive = false;
    };
  }, [fetchBoard]);

  const load = result?.load ?? null;
  const board = load?.board ?? null;
  return (
    <Panel id="short-interest" label="Short interest">
      <PanelHeader
        eyebrow="FINRA, twice a month"
        title="Shares sold short"
        aside={board ? <Pill tone="muted">{longDate(board.date)}</Pill> : undefined}
      >
        Selling short means borrowing shares, selling them, and buying them back later to return them. Twice a month FINRA
        counts, for every US stock, the shares that have been sold short through US brokers and not yet bought back (for a
        company that files as a foreign company and is also listed on its home market, short sales there are not in the count). The last column is how
        many days it would take to buy them all back if every share traded on a usual day went to that. These lists show
        what the report says; they have not been tested here as a sign of where prices go next.
      </PanelHeader>
      {result === undefined ? (
        <p className="px-4 py-3 text-sm text-muted sm:px-5">Loading the latest report.</p>
      ) : !load ? (
        <p className="px-4 py-3 text-sm text-muted sm:px-5">The stored reports could not be read just now.</p>
      ) : !board ? (
        <p className="px-4 py-3 text-sm text-muted sm:px-5">
          {load.reading ? `The report for ${longDate(load.reading.date)} is being read now and will appear here when it is complete.` : "No report has been read yet."}
        </p>
      ) : (
        <>
          <p className="px-4 pt-3 text-sm text-muted sm:px-5" data-lineage="short-share" title={lineageNote("short-share", { readAt: board.firstSeen ?? null })}>
            This report counts the shares as of {longDate(board.date)} and covers {board.stocks.toLocaleString("en-US")} of the site's stocks. FINRA publishes each report several working days after that date; this site first saw it on {longDate(board.firstSeen)} (<ReadAt at={board.firstSeen} every="16 days" from="short-share" />).
            {board.previousDate ? ` The smaller figure under the days is from the report for ${longDate(board.previousDate)}.` : ""}
            {load.reading ? ` A newer report, for ${longDate(load.reading.date)}, is being read now.` : ""}
          </p>
          <Table rows={board.highest} kind="days" caption="Most days of trading needed to buy back the shares sold short" />
          <Table rows={board.rises} kind="rise" caption={`Biggest rises in shares sold short since the report before (stocks that had at least ${RISE_MIN_PREVIOUS.toLocaleString("en-US")} shares short then)`} />
          <p className="px-4 pt-2 text-xs text-muted sm:px-5">
            "Report before" is the shares short FINRA gives for the previous count. "Shares traded on a usual day" is FINRA's own average daily volume figure, the one the days to cover are worked out from. "Revised" marks a figure FINRA changed after first publishing it; "split" means the share count changed between the two reports, so no change is given. As above, none of this has been tested here as a sign of where prices go next.
          </p>
        </>
      )}
      {load && load.dates.length > 0 ? (
        <Fold summary="Every report this site has stored" hint={`${load.dates.length} report${load.dates.length === 1 ? "" : "s"}`} className="border-t border-border">
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="text-left text-muted">
                  <th className="py-1 pr-3 font-medium">Shares counted as of</th>
                  <th className="py-1 pr-3 font-medium">First seen here</th>
                  <th className="py-1 pr-3 text-right font-medium">Site stocks kept</th>
                  <th className="py-1 font-medium">State</th>
                </tr>
              </thead>
              <tbody>
                {load.dates.map((d) => (
                  <tr key={d.date} className="border-t border-border">
                    <td className="py-1 pr-3 tabular-nums">{longDate(d.date)}</td>
                    <td className="py-1 pr-3 tabular-nums">{d.firstSeen ? longDate(d.firstSeen) : "–"}</td>
                    <td className="py-1 pr-3 text-right tabular-nums">{Number.isFinite(d.kept) ? d.kept.toLocaleString("en-US") : "–"}</td>
                    <td className="py-1 text-muted">
                      {d.complete ? "Fully read" : "Still being read"}
                      {d.backfilled ? "; an older report, read after a newer one was already stored" : ""}
                      {board && d.date === board.date ? "; shown above" : ""}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {load.reading ? (
            <p className="mt-2 text-xs text-muted">
              The report for {longDate(load.reading.date)} is being read: {load.reading.read.toLocaleString("en-US")}{load.reading.total != null ? ` of ${load.reading.total.toLocaleString("en-US")}` : ""} rows so far.
            </p>
          ) : null}
        </Fold>
      ) : null}
      {load?.pause ? (
        <p className="border-t border-border px-4 py-2 text-xs text-muted sm:px-5">
          Reading from FINRA is paused {load.pause.until ? `until ${new Date(load.pause.until).toLocaleString("en-US")}` : "until the owner restarts it"} because FINRA turned a request down on {longDate(load.pause.at)}.
        </p>
      ) : null}
      <p className="border-t border-border px-4 py-2 text-xs text-muted sm:px-5">
        Source:{" "}
        <a className="underline" href={FINRA_SI_PAGE} target="_blank" rel="noreferrer">
          FINRA equity short interest
        </a>
        , for personal, non-commercial use.
      </p>
    </Panel>
  );
}
