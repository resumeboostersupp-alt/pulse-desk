// One short reading a market (sent8, 2027-01-01): what is unusual and who feels it, then whether the groups agree, how old
// it is and the price before. Every line it is made of stays behind "Show me more", with its source. It feeds no buy, lean
// or score. While its switch is off the pages look as before.
import { useEffect, useState, type ReactNode } from "react";
import { useServerFn } from "@tanstack/react-start";
import { FearLines, FearLinesAt } from "@/components/fear-lines";
import { ManagersHere, SaidHere, SaidLines } from "@/components/said-lines";
import { Fold } from "@/components/ui/fold";
import { ReadFailed } from "@/components/ui/states";
import { loadOne } from "@/lib/sent8/one.functions";
import { forTab, INTRO, noneSaid, NOT_IN, ONE_MARKETS, oneAt, restOf, TITLE, usualSaid, type OneLine } from "@/lib/sent8/one";

export type GotOne = Awaited<ReturnType<typeof loadOne>>;
/** Undefined while it loads. */
export function useOne(): GotOne | undefined {
  const load = useServerFn(loadOne);
  const [got, setGot] = useState<GotOne | undefined>(undefined);
  useEffect(() => {
    let live = true;
    load().then((r) => live && setGot(r)).catch(() => live && setGot({ lines: null, unavailable: "The page could not reach the server." }));
    return () => { live = false; };
  }, [load]);
  return got;
}

/** On the Sentiment tab, above its table. Nothing while the switch is off. */
export function OneReading({ got, tab }: { got: GotOne; tab: string }) {
  if (got.unavailable) return <div className="mb-3"><ReadFailed what={TITLE} detail={got.unavailable} /></div>;
  return got.lines ? <OneReadingBody lines={forTab(got.lines, tab)} more={<><FearLines /><SaidLines /></>} /> : null;
}
export function OneReadingBody({ lines, more }: { lines: readonly OneLine[]; more: ReactNode }) {
  const odd = lines.filter((l) => l.state === "unusual"), usual = usualSaid(lines);
  return (
    <section className="mb-3 rounded-xl border border-border bg-surface px-4 py-3 text-sm" data-one-reading>
      <h3 className="t-label text-muted">{TITLE}</h3>
      <p className="mt-1 text-xs text-muted">{INTRO}</p>
      {odd.length > 0 && (
        <ul className="mt-2 divide-y divide-border">
          {odd.map((l) => <li key={l.id} className="py-2" data-one-line={l.id}><h4 className="text-xs font-medium text-muted">{l.title}</h4><Said line={l} /></li>)}
        </ul>
      )}
      {usual && <p className={odd.length ? "border-t border-border pt-2" : "mt-2"}>{usual}</p>}
      <p className="mt-1 text-xs text-muted">{noneSaid(lines)}</p>
      <Fold summary="Show me more" hint="every reading, its source and what central banks said" className="mt-3" inset lazy>
        <p className="text-xs text-muted">{NOT_IN}</p>
        {more}
      </Fold>
    </section>
  );
}
function Said({ line }: { line: OneLine }) {
  return (
    <>
      <p className="font-medium">{line.said}</p>
      <p className="mt-0.5 text-xs text-muted">{restOf(line)}</p>
    </>
  );
}

/** On a market's own page: its reading, or both sides of a currency pair. Without one, what central banks said as before. */
export function OneHere({ id, kind }: { id: string; kind: string }) {
  const got = useOne();
  if (!got) return null;
  const lines = got.lines ? oneAt(got.lines, id, kind) : [];
  if (!lines.length) return <SaidHere id={id} kind={kind} />;
  const ids = ONE_MARKETS.filter((m) => lines.some((l) => l.id === m.id));
  return <OneHereBody lines={lines} more={<div className="space-y-3"><FearLinesAt ids={ids.flatMap((m) => m.lines)} />{ids.some((m) => m.managers) && <ManagersHere />}<SaidHere id={id} kind={kind} /></div>} />;
}
export function OneHereBody({ lines, more }: { lines: readonly OneLine[]; more: ReactNode }) {
  return (
    <section className="rounded-xl border border-border bg-surface px-4 py-3 text-sm" data-one-here>
      <h3 className="t-label text-muted">Is anything unusual?</h3>
      {lines.map((l) => <div key={l.id} className="mt-1"><Said line={l} /></div>)}
      <p className="mt-1 text-xs text-muted">{INTRO}</p>
      <Fold summary="Show me more" hint="every reading and its source" className="mt-2" inset lazy>{more}</Fold>
    </section>
  );
}
