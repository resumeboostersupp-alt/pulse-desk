// "What holds up" (nextlevel bets 1 and 12, 2026-12-14): Proof's first section, Today's 3-line strip, and the Retired
// fold. Rules in src/lib/holds-up.ts; every figure is a stored verdict's own words or a kept live record. No direction
// or return claim is shown as holding up. Not advice; no orders, no sizing.
import { useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { loadHoldsUp, type HoldsUpLine, type HoldsUpView } from "@/lib/holds-up.functions";
import { stripLines, NO_CORRECTION } from "@/lib/holds-up";
import { Fold } from "@/components/ui/fold";
import { Pill, type PillTone } from "@/components/ui/pill";
import { SiteLink, TestLink } from "@/components/ui/site-link";
import { pageTitle, type Tab } from "@/lib/nav";

type Load = { view: HoldsUpView | null; unavailable: string | null };

function useHoldsUp(): Load | null {
  const load = useServerFn(loadHoldsUp);
  const [state, setState] = useState<Load | null>(null);
  useEffect(() => {
    let live = true;
    load()
      .then((s) => live && setState(s))
      .catch((e: unknown) => live && setState({ view: null, unavailable: e instanceof Error ? e.message : "Could not be read." }));
    return () => {
      live = false;
    };
  }, [load]);
  return state;
}

const LIVE_TONE: Record<HoldsUpLine["record"]["state"], PillTone> = { holding: "up", "too few": "muted", "none yet": "muted", below: "down", unread: "muted" };
const LIVE_WORD: Record<HoldsUpLine["record"]["state"], string> = { holding: "holding live", "too few": "grading", "none yet": "no grades yet", below: "live record below backtest", unread: "live record unread" };

function Line({ l }: { l: HoldsUpLine }) {
  return (
    <li className="border-t border-border px-4 py-2.5 first:border-t-0" data-holds-up={l.id}>
      <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
        <span className="text-sm font-medium">{l.claim}</span>
        <span className="ml-auto flex gap-1">
          <Pill tone={l.verdict === "passed" ? "up" : "accent"}>{l.verdict}</Pill>
          <Pill tone={LIVE_TONE[l.record.state]}>{LIVE_WORD[l.record.state]}</Pill>
        </span>
      </div>
      <p className="mt-0.5 text-sm text-muted">Backtest: {l.result}</p>
      <p className="mt-0.5 text-sm text-muted">{l.record.text}</p>
      <p className="mt-0.5 text-xs text-muted">
        Whole-register correction: {l.correction === NO_CORRECTION ? `${NO_CORRECTION} (its results file gives no readable p yet)` : l.correction}
        {l.caveat ? ` · ${l.caveat}` : ""} · <TestLink id={l.registerId}>the test and its figures</TestLink>
      </p>
    </li>
  );
}

function Group({ title, hint, lines }: { title: string; hint: string; lines: HoldsUpLine[] }) {
  return (
    <div className="border-t border-border">
      <h3 className="px-4 pt-3 text-sm font-medium">{title}</h3>
      <p className="px-4 text-xs text-muted">{hint}</p>
      {lines.length ? <ul className="mt-1">{lines.map((l) => <Line key={l.id} l={l} />)}</ul> : <p className="px-4 py-2 text-sm text-muted">None listed right now.</p>}
    </div>
  );
}

/** The Retired fold: every reading whose registered test failed, no longer shown as a lean anywhere. */
export function RetiredFold({ view }: { view: Pick<HoldsUpView, "retired"> }) {
  if (!view.retired.length) return null;
  return (
    <Fold summary={`Retired (${view.retired.length})`} hint="failed their registered tests: no longer shown as leans" className="border-t border-border">
      <p className="px-4 pb-2 text-xs text-muted">A reading whose registered test failed (or showed no edge after costs) is not shown as a lean on any page: the Signals strip folds it here with no firing list. Untested readings are not retired; they keep their untested badge.</p>
      <ul>
        {view.retired.map((r) => (
          <li key={r.id} className="border-t border-border px-4 py-2 text-sm">
            <span className="font-medium">{r.name}</span>
            <span className="text-muted"> · {r.why} </span>
            <TestLink id={r.testId} className="text-xs">the test</TestLink>
            {r.tabs.length ? (
              <span className="text-xs text-muted">
                {" "}· was on:{" "}
                {r.tabs.map((t, i) => (
                  <span key={t}>
                    {i ? ", " : ""}
                    <SiteLink to={{ tab: t as Tab }} className="inline-block py-1">{pageTitle(t as Tab)}</SiteLink>
                  </span>
                ))}
              </span>
            ) : null}
          </li>
        ))}
      </ul>
    </Fold>
  );
}

export function HoldsUpBody({ view }: { view: HoldsUpView }) {
  return (
    <section className="rounded-xl border border-border bg-surface" data-holds-up-panel aria-label="What holds up">
      <header className="px-4 pb-3 pt-3">
        <h2 className="text-base font-semibold">What holds up</h2>
        <p className="mt-1 max-w-3xl text-sm text-muted">
          Only readings whose registered test passed and whose live record is being kept: each shows its backtest in the test's own words, its live record and the whole-register correction. The site can say how big moves are likely to be and how wide a range to expect; it cannot say which way. Not advice.
        </p>
        {view.notes.map((n) => <p key={n} className="mt-1 text-sm text-muted">{n}</p>)}
      </header>
      <Group title="How big, not which way" hint="Ranges, size of the next move, big-move chance either way, earnings-window size" lines={view.size} />
      <Group title="Fair prices and calibration" hint="Where a market price exists, the price is shown first" lines={view.price} />
      {view.crowd ? (
        <div className="border-t border-border px-4 py-2.5 text-sm">
          <span className="font-medium">Context, not a test of ours: the exchanges' own prices (Kalshi and Polymarket), live.</span>
          <span className="text-muted"> {view.crowd.line}</span>
        </div>
      ) : null}
      <div className="border-t border-border px-4 py-3">
        <h3 className="text-sm font-medium">Which way: nothing holds up</h3>
        <p className="mt-1 max-w-3xl text-sm text-muted">{view.direction} <SiteLink to={{ tab: "report" }} className="inline-block py-1">Every test and its verdict</SiteLink></p>
      </div>
      {view.noLive.length ? (
        <Fold summary={`Passed on history, no live record yet (${view.noLive.length})`} hint="not listed as holding up until a live record is kept" className="border-t border-border">
          <ul>{view.noLive.map((l) => <Line key={l.id} l={l} />)}</ul>
        </Fold>
      ) : null}
      {view.dropped.length ? (
        <p className="border-t border-border px-4 py-2 text-xs text-muted">
          No longer listed, because their tests no longer read passed: {view.dropped.map((d) => `${d.claim} (${d.verdict})`).join("; ")}.
        </p>
      ) : null}
      <RetiredFold view={view} />
    </section>
  );
}

/** Proof's first section. */
export function HoldsUpPanel() {
  const s = useHoldsUp();
  if (!s) return <section className="rounded-xl border border-border bg-surface px-4 py-3 text-sm text-muted">Reading what holds up…</section>;
  if (!s.view) return <section className="rounded-xl border border-border bg-surface px-4 py-3 text-sm text-muted">What holds up could not be read: {s.unavailable}</section>;
  return <HoldsUpBody view={s.view} />;
}

/** Today's 3-line strip, linking to the full view on Proof. */
export function ProofStrip() {
  const s = useHoldsUp();
  const lines = s?.view ? stripLines(s.view) : null;
  return (
    <section aria-label="What holds up" data-proof-strip className="rounded-xl border border-border bg-surface px-4 py-2.5">
      <p className="text-xs font-semibold uppercase tracking-wider text-muted">What holds up</p>
      {lines ? (
        <ul className="mt-1 space-y-0.5 text-sm">
          {lines.map((t) => <li key={t}>{t}</li>)}
        </ul>
      ) : (
        <p className="mt-1 text-sm text-muted">{s ? `Could not be read: ${s.unavailable}` : "Reading…"}</p>
      )}
      <p className="mt-1 text-xs"><SiteLink to={{ tab: "works" }} className="inline-block py-1">Each one, its backtest and its live record</SiteLink></p>
    </section>
  );
}
