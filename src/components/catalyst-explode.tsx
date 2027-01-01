// "Most likely to explode next" and "Just happened" (catalysts4 stage C). Every factor is shown on every row, with one
// sentence of why and what would make it wrong. Size only, untested until its forward record is judged: never an order,
// a size to trade or a direction.
import { useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { Panel, PanelHeader } from "@/components/ui/panel";
import { UntestedChip } from "@/components/ui/untested-chip";
import { CatalystTypeChip } from "@/components/catalyst-id-chips";
import { loadExplodeViewFn, type ExplodeView } from "@/lib/catalyst-explode.functions";
import { EXPLODE_ID, EXPLODE_VERSION } from "@/lib/catalyst-explode";
import { CATALYST_TRADED } from "@/lib/tests3/round3f";

type Open = (symbol: string) => void;
let viewPromise: Promise<{ view: ExplodeView | null; unavailable: string | null }> | null = null;
let viewAt = 0;

function useExplodeView(): { view: ExplodeView | null; unavailable: string | null } | undefined {
  const fetchView = useServerFn(loadExplodeViewFn);
  const [got, setGot] = useState<{ view: ExplodeView | null; unavailable: string | null } | undefined>(undefined);
  useEffect(() => {
    let cancel = false;
    if (!viewPromise || Date.now() - viewAt > 10 * 60_000) {
      viewAt = Date.now();
      viewPromise = fetchView().catch(() => ({ view: null, unavailable: "The list could not be read." }));
    }
    void viewPromise.then((v) => !cancel && setGot(v));
    return () => { cancel = true; };
  }, [fetchView]);
  return got;
}

const pc = (x: number | null | undefined, d = 1) => (x == null ? "–" : `${(x * 100).toFixed(d)}%`);

function TallyLine({ t }: { t: ExplodeView["tally"] }) {
  if (!t) return null;
  if (!t.graded) return <>Forward record ({EXPLODE_ID}): {t.rows.toLocaleString("en-US")} rows written{t.firstDay ? ` since ${t.firstDay}` : ""}, no report graded yet.</>;
  const share = (s: { graded: number; big: number }) => (s.graded ? `${s.big} of ${s.graded} (${pc(s.big / s.graded, 0)})` : "none graded");
  return <>Forward record so far ({EXPLODE_ID}): moved 25%+ in the top fifth {share(t.top)}, the rest {share(t.rest)}. Judged at 400 graded reports; until then this proves nothing.</>;
}

export function ExplodeNext({ onOpen }: { onOpen?: Open }) {
  const got = useExplodeView();
  const view = got?.view;
  const rows = view?.rows.filter((r) => r.score != null) ?? [];
  return (
    <Panel label="Most likely to explode next">
      <PanelHeader eyebrow="Catalysts · next 20 sessions" title="Most likely to explode next" aside={<UntestedChip note={`Untested: the score (version ${EXPLODE_VERSION}) is registered as ${EXPLODE_ID} and recorded every session; it has not been judged. Size either way, not a direction.`} />}>
        Stocks with an earnings date in the next 20 sessions, ranked by the chance of a 25% move over two sessions: the measured base rate for stocks that price, times the stock's own past report moves, short-interest squeeze fuel and a quiet stretch before the date. Every factor is shown. A move this size can be down as easily as up.
      </PanelHeader>
      {got === undefined ? <p className="px-4 py-3 text-sm text-muted sm:px-5">Loading…</p> : !view ? <p className="px-4 py-3 text-sm text-muted sm:px-5">{got.unavailable ?? "The list could not be read."}</p> : (
        <>
          {rows.length ? (
            <ol className="divide-y divide-border">
              {rows.slice(0, 25).map((r) => (
                <li key={r.symbol} className="px-4 py-2 text-xs sm:px-5">
                  <div className="flex flex-wrap items-baseline gap-x-2">
                    <span className="w-6 text-right tabular-nums text-muted">{r.rank}</span>
                    {onOpen ? <button type="button" className="cell-tap font-mono text-sm font-semibold hover:underline" onClick={() => onOpen(r.symbol)}>{r.symbol}</button> : <span className="font-mono text-sm font-semibold">{r.symbol}</span>}
                    <span className="text-muted">report {r.reportDate}{r.topFifth ? " · top fifth" : ""}</span>
                    <span className="ml-auto font-mono tabular-nums" title="Base rate x the lit factors: a ranking number, not a probability for this stock">score {pc(r.score)}</span>
                  </div>
                  <ul className="mt-1 flex flex-wrap gap-1">
                    {r.factors.map((f) => (
                      <li key={f.key} title={f.words} tabIndex={0} className={`rounded border px-1.5 py-0.5 font-mono text-[11px] ${f.lit ? "border-primary/50 text-fg" : "border-border text-muted"}`}>
                        {f.label} {f.key === "base" ? pc(f.value) : `x${f.value.toFixed(2)}`}
                      </li>
                    ))}
                    {r.dilution ? <li title={`A ${r.dilution.form} filed ${r.dilution.date}: the company can sell shares into a jump.`} tabIndex={0} className="rounded border border-down/50 px-1.5 py-0.5 font-mono text-[11px] text-down">dilution overhang</li> : null}
                    {r.implied != null ? <li title="Options-implied move: shown only, not in the score (no stored history to test it)." tabIndex={0} className="rounded border border-border px-1.5 py-0.5 font-mono text-[11px] text-muted">options ±{pc(Math.exp(r.implied) - 1)}</li> : null}
                  </ul>
                  <p className="mt-1 text-muted">{r.why}</p>
                  <p className="mt-0.5 text-muted"><span className="font-medium text-fg">Could be wrong:</span> {r.wrong.join(" ")}</p>
                </li>
              ))}
            </ol>
          ) : <p className="px-4 py-3 text-sm text-muted sm:px-5">No stored earnings date falls in the next 20 sessions.</p>}
          <div className="space-y-1 border-t border-border px-4 py-3 text-xs text-muted sm:px-5">
            <p><TallyLine t={view.tally} /></p>
            {view.notes.map((n) => <p key={n}>{n}</p>)}
            <p>The base rates in the score stay as they were written down before this list started. {CATALYST_TRADED}</p>
            <p>Only earnings dates are scheduled catalysts the site stores. There is no stored FDA decision (PDUFA) calendar, so drug decisions cannot be listed here; trial completion dates are on the trials card. Float is not stored. Survivors-only history.</p>
          </div>
        </>
      )}
    </Panel>
  );
}

export function JustHappened({ onOpen }: { onOpen?: Open }) {
  const got = useExplodeView();
  const just = got?.view?.just ?? [];
  return (
    <Panel label="Just happened">
      <PanelHeader eyebrow="Catalysts · last 2 sessions" title="Just happened" aside={<UntestedChip note="Labels from the catalyst identifier with each kind's measured record; no call on where the price goes next." />}>
        Catalysts identified in the last two sessions, the move since, and what events of the same kind have done before: how often they moved 25%, and after an earnings jump or drop of 10%, whether the move kept going.
      </PanelHeader>
      {got === undefined ? <p className="px-4 py-3 text-sm text-muted sm:px-5">Loading…</p> : just.length ? (
        <ul className="divide-y divide-border">
          {just.slice(0, 25).map((j) => (
            <li key={`${j.chip.symbol}:${j.chip.type}`} className="px-4 py-2 text-xs sm:px-5">
              <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
                {onOpen ? <button type="button" className="cell-tap font-mono text-sm font-semibold hover:underline" onClick={() => onOpen(j.chip.symbol)}>{j.chip.symbol}</button> : <span className="font-mono text-sm font-semibold">{j.chip.symbol}</span>}
                <CatalystTypeChip chip={j.chip} showDay ctx={{ price: j.price }} />
                {j.reaction != null ? <span className={`font-mono tabular-nums ${j.reaction > 0 ? "text-up" : j.reaction < 0 ? "text-down" : "text-muted"}`}>{j.reaction > 0 ? "+" : ""}{pc(Math.exp(j.reaction) - 1)} since</span> : null}
              </div>
              {j.chip.title ? <p className="mt-0.5 truncate text-muted" title={j.chip.title}>{j.chip.title}</p> : null}
              <p className="mt-0.5 text-muted">{j.record}</p>
              {j.after ? <p className="mt-0.5 text-muted">{j.after}</p> : null}
            </li>
          ))}
        </ul>
      ) : <p className="px-4 py-3 text-sm text-muted sm:px-5">No catalyst identified in the last two sessions.</p>}
    </Panel>
  );
}
