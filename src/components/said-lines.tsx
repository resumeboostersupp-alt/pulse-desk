// What central banks said, one line a currency or market (sent7, 2027-01-01): all of them on the Sentiment tab, and a
// market's own on its page. A description: it feeds no buy, lean or score. Draws nothing while its switch is off.
import { useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { Fold } from "@/components/ui/fold";
import { ReadFailed } from "@/components/ui/states";
import { daySaid } from "@/lib/sent4/lines";
import { COUNTED, CREDIT, linesAt, MANAGERS_CREDIT, NO_SIGNAL, NO_TONE, TITLE, type ManagersLine, type SaidLine } from "@/lib/sent7/lines";
import { loadSaid } from "@/lib/sent7/said.functions";

type Got = Awaited<ReturnType<typeof loadSaid>>;
function useSaid(): Got | null {
  const load = useServerFn(loadSaid);
  const [got, setGot] = useState<Got | null>(null);
  useEffect(() => {
    let live = true;
    load().then((r) => live && setGot(r)).catch(() => live && setGot(null));
    return () => { live = false; };
  }, [load]);
  return got;
}

export function SaidLines() {
  const got = useSaid();
  if (got?.unavailable) return <ReadFailed what={TITLE} detail={got.unavailable} />;
  return got?.said ? <SaidBody {...got.said} /> : null;
}
export function SaidBody({ lines, managers, elsewhere }: { lines: readonly SaidLine[]; managers: readonly ManagersLine[]; elsewhere: number }) {
  return (
    <section className="mt-3 rounded-xl border border-border bg-bg px-4 py-3 text-sm" data-said-lines>
      <h4 className="font-medium">{TITLE}</h4>
      <p className="mt-1 text-xs text-muted">{NO_SIGNAL}</p>
      {lines.length ? <Rows lines={lines} /> : <p className="mt-2">We hold nothing said in the last 30 days.</p>}
      {managers.length > 0 && (
        <div className="mt-2 border-t border-border"><ManagersRows managers={managers} /></div>
      )}
      <Fold summary="How we count, and where this comes from" className="mt-3" inset>
        <div className="space-y-2 text-xs text-muted">
          <p>{COUNTED}{elsewhere > 0 ? ` ${elsewhere} more ${elsewhere === 1 ? "piece came" : "pieces came"} from banks of other countries.` : ""}</p>
          <p>{NO_TONE}</p>
          <p>{CREDIT}{managers.length > 0 ? ` ${MANAGERS_CREDIT}` : ""}</p>
        </div>
      </Fold>
    </section>
  );
}

function ManagersRows({ managers }: { managers: readonly ManagersLine[] }) {
  return (
    <ul className="divide-y divide-border">
      {managers.map((m) => (
        <li key={m.id} className="py-2" data-managers-line={m.id}>
          <div className="flex flex-wrap items-baseline justify-between gap-x-3">
            <span className="font-medium">{m.said}</span>
            <span className="text-xs text-muted">{m.age}</span>
          </div>
          {m.how && <p className="mt-0.5 text-xs text-muted">{m.how}</p>}
          {m.before && <p className="mt-0.5 text-xs text-muted">{m.before}</p>}
        </li>
      ))}
    </ul>
  );
}
/** The two managers' lines alone, on the euro's own page (sent8). */
export function ManagersHere() {
  const managers = useSaid()?.said?.managers ?? [];
  return managers.length ? <div><ManagersRows managers={managers} /><p className="mt-1 text-xs text-muted">{MANAGERS_CREDIT}</p></div> : null;
}

/** On a market's own page: its line, or both sides of a currency pair. */
export function SaidHere({ id, kind }: { id: string; kind: string }) {
  const got = useSaid(), lines = got?.said ? linesAt(got.said.lines, id, kind) : [];
  return lines.length ? <SaidHereBody lines={lines} /> : null;
}
export function SaidHereBody({ lines }: { lines: readonly SaidLine[] }) {
  return (
    <section className="rounded-xl border border-border bg-surface px-4 py-3 text-sm" data-said-here>
      <h3 className="t-label text-muted">What central banks said</h3>
      <Rows lines={lines} />
      <p className="mt-1 text-xs text-muted">{NO_SIGNAL} {CREDIT}</p>
    </section>
  );
}
function Rows({ lines }: { lines: readonly SaidLine[] }) {
  return (
    <ul className="mt-1 divide-y divide-border">
      {lines.map((l) => (
        <li key={l.id} className="py-2" data-said-line={l.id}>
          <p className="font-medium">{l.said}</p>
          <p className="mt-0.5 text-xs text-muted">{l.by}. {l.before}</p>
          <Fold summary={l.titles.length < l.n30 ? `The newest ${l.titles.length} titles` : l.n30 === 1 ? "Its title" : "The titles"} className="mt-1" inset>
            <ul className="space-y-1">
              {l.titles.map((t) => (
                <li key={t.link}>
                  <a href={t.link} target="_blank" rel="noreferrer noopener" className="underline-offset-2 hover:underline">{t.title}</a>
                  <span className="text-xs text-muted"> · {t.who} · {daySaid(t.day)}</span>
                </li>
              ))}
            </ul>
          </Fold>
        </li>
      ))}
    </ul>
  );
}
