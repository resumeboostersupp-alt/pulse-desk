// Fear and big traders' bets, one line a market (sent4, 2026-12-31). A description: it feeds no buy, lean or score.
// Draws nothing while its switch is off.
import { useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { Fold } from "@/components/ui/fold";
import { ReadFailed } from "@/components/ui/states";
import { loadFearLines } from "@/lib/sent4/lines.functions";
import { MORE_CREDIT, MORE_NOT_HELD } from "@/lib/sent5/words";
import { CREDIT, MOVE_SAID, NO_SIGNAL, NOT_HELD, RULE_SAID, TITLE, type Line } from "@/lib/sent4/lines";

/** Drawn only with the lines of sent5, which have a switch of their own. */
const MORE = new Set<Line["kind"]>(["survey", "flows", "swing"]);
type Got = { lines: Line[] | null; unavailable: string | null };

function useFear(): Got | null {
  const load = useServerFn(loadFearLines);
  const [got, setGot] = useState<Got | null>(null);
  useEffect(() => {
    let live = true;
    load().then((r) => live && setGot(r)).catch(() => live && setGot(null));
    return () => { live = false; };
  }, [load]);
  return got;
}

export function FearLines() {
  const got = useFear();
  if (got?.unavailable) return <ReadFailed what={TITLE} detail={got.unavailable} />;
  if (!got?.lines) return null;
  return <FearLinesBody lines={got.lines} />;
}

export function FearLinesBody({ lines }: { lines: readonly Line[] }) {
  const odd = lines.filter((l) => l.step === "more" || l.step === "less"), usual = lines.filter((l) => l.step === "usual"), none = lines.filter((l) => l.step == null), more = lines.some((l) => MORE.has(l.kind));
  return (
    <section className="mt-3 rounded-xl border border-border bg-bg px-4 py-3 text-sm" data-fear-lines>
      <h4 className="font-medium">{TITLE}</h4>
      <p className="mt-1 text-xs text-muted">{NO_SIGNAL}</p>
      <p className="mt-1 text-xs text-muted">{RULE_SAID}</p>
      <h5 className="t-label mt-3 text-muted">Not as usual ({odd.length} of {odd.length + usual.length})</h5>
      {odd.length ? <Rows lines={odd} /> : <p className="mt-1">Every market we can read is about as usual.</p>}
      {usual.length > 0 && (
        <Fold summary={`About as usual (${usual.length})`} hint={usual.map((l) => l.name).join(", ")} className="mt-3" inset>
          <Rows lines={usual} />
        </Fold>
      )}
      <Fold summary="What we cannot say, and where this comes from" className="mt-3" inset>
        <div className="space-y-2 text-xs text-muted">
          {none.map((l) => <p key={l.id}>{l.said}</p>)}
          <p>{more ? MORE_NOT_HELD : NOT_HELD}</p>
          <p>{MOVE_SAID}</p>
          <p>{CREDIT}{more ? ` ${MORE_CREDIT}` : ""}</p>
        </div>
      </Fold>
    </section>
  );
}
/** The lines of one market alone, for its own page (sent8). */
export function FearLinesAt({ ids }: { ids: readonly string[] }) {
  const got = useFear();
  if (got?.unavailable) return <ReadFailed what={TITLE} detail={got.unavailable} />;
  const mine = got?.lines?.filter((l) => ids.includes(l.id)) ?? [];
  return mine.length ? <FearLinesAtBody lines={mine} /> : null;
}
export function FearLinesAtBody({ lines }: { lines: readonly Line[] }) {
  return (
    <div data-fear-lines-at>
      <Rows lines={lines} />
      <p className="mt-1 text-xs text-muted">{RULE_SAID} {MOVE_SAID} {CREDIT}{lines.some((l) => MORE.has(l.kind)) ? ` ${MORE_CREDIT}` : ""}</p>
    </div>
  );
}
function Rows({ lines }: { lines: readonly Line[] }) {
  return (
    <ul className="mt-1 divide-y divide-border">
      {lines.map((l) => (
        <li key={l.id} className="py-2" data-fear-line={l.id}>
          <div className="flex flex-wrap items-baseline justify-between gap-x-3">
            <span className="font-medium">{l.said}</span>
            <span className="text-xs text-muted">{l.age}</span>
          </div>
          <p className="mt-0.5 text-xs text-muted">{l.how}</p>
          <p className="mt-0.5 text-xs text-muted">{l.before}</p>
        </li>
      ))}
    </ul>
  );
}
