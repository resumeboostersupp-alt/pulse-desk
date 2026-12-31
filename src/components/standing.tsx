// algo30: the first thing on the Tests tab. Has anything made money on new days, what comes next, and how good our own
// guesses were. The words and counts come from src/lib/algo30 (tested); nothing is worked out here.
import { useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { Fold } from "@/components/ui/fold";
import { Pill } from "@/components/ui/pill";
import { TestLink } from "@/components/ui/site-link";
import type { Standing as View } from "@/lib/algo30/standing";
import { KNOW, KNOW_FOOT, KNOW_TITLE, knowWords } from "@/lib/card15/know";
import { loadStanding } from "@/lib/algo30/standing.functions";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** "Feb 17", with the year once it is not this one. */
export const dayWords = (day: string, year: string) => `${MONTHS[Number(day.slice(5, 7)) - 1]} ${Number(day.slice(8, 10))}${day.startsWith(year) ? "" : `, ${day.slice(0, 4)}`}`;
const FIRST = 5;

function Rows({ rows, year }: { rows: View["next"]; year: string }) {
  return (
    <ul className="divide-y divide-border">
      {rows.map((a) => (
        <li key={a.ids[0]} className="py-2 text-sm">
          <p className="flex flex-wrap items-center gap-x-2">
            <span className="font-mono text-xs text-muted">{a.count ? `${a.count}, ${dayWords(a.day, year)} at the latest` : dayWords(a.day, year)}</span>
            {a.money ? <Pill tone="accent">Decides money</Pill> : null}
          </p>
          <p className="font-medium"><TestLink id={a.ids[0]}>{a.ask}</TestLink></p>
          <p className="text-xs leading-relaxed text-muted">If yes: {a.yes} If no: {a.no}{a.again ? ` If it is not clear yet, we look again on ${dayWords(a.again, year)}.` : ""}</p>
        </li>
      ))}
    </ul>
  );
}

export function StandingCard({ view, year }: { view: View; year: string }) {
  const w = view.words, money = view.next.filter((a) => a.money), g = view.guesses;
  const main = view.next.filter((a) => a.main), small = view.next.filter((a) => !a.main), first = main.slice(0, FIRST), later = main.slice(FIRST);
  return (
    <section className="rounded-xl border border-border bg-surface px-4 py-3" data-standing="">
      <h2 className="text-base font-semibold">{w.lead}</h2>
      <ul className="mt-1 max-w-[70ch] list-disc space-y-0.5 pl-4 text-sm text-muted">{w.lines.map((l) => <li key={l}>{l}</li>)}</ul>
      {first.length ? (
        <>
          <h3 className="mt-3 text-sm font-semibold">When we will know more</h3>
          {money.length ? <p className="text-xs text-muted">The first that decides whether a kind of bet may show an amount of money: {dayWords(money[0].day, year)}. Until then every amount is practice, at $0.</p> : null}
          <Rows rows={first} year={year} />
          {later.length ? <Fold summary={`${later.length} later answers`} className="-mx-4"><Rows rows={later} year={year} /></Fold> : null}
          {small.length ? <Fold summary={`${small.length} smaller steps on the way`} className="-mx-4"><Rows rows={small} year={year} /></Fold> : null}
          <p className="text-xs text-muted">With too few cases on its day, a test says "too few to tell".</p>
        </>
      ) : null}
      {view.know ? (
        <Fold summary={KNOW_TITLE} className="-mx-4">
          <ul className="max-w-[70ch] divide-y divide-border text-sm" data-know="">
            {KNOW.map((k) => <li key={k.id} className="py-2"><p className="font-medium">{k.name}</p><p className="text-muted">{knowWords(k)}</p></li>)}
          </ul>
          <p className="pb-2 text-xs text-muted">{KNOW_FOOT}</p>
        </Fold>
      ) : null}
      <Fold summary="How good were our own guesses?" hint={`${g.total.right} of ${g.total.guesses} came out as we said`} className="-mx-4">
        <div className="pb-2 text-xs">
          <p className="max-w-[70ch] text-muted">Before many tests we write down how sure we are of the answer. On average we said {g.total.said} in 100, and {g.total.came} in 100 came out so. Many were guesses that something would not work. Guesses about one test hang together, so this is a rough check.</p>
          <table className="mt-2 w-full max-w-md text-left">
            <thead className="text-muted"><tr><th className="py-1 pr-2 font-medium">How sure we were</th><th className="py-1 pr-2 text-right font-medium">Guesses</th><th className="py-1 text-right font-medium">Came true</th></tr></thead>
            <tbody>
              {[...g.tens.map((t) => ({ ...t, name: `${t.name} in 100` })), ...g.areas].map((t) => (
                <tr key={t.name} className="border-t border-border"><td className="py-1 pr-2">{t.name}</td><td className="py-1 pr-2 text-right font-mono">{t.guesses}</td><td className="py-1 text-right font-mono">{t.right} ({t.came} in 100)</td></tr>
              ))}
            </tbody>
          </table>
        </div>
      </Fold>
    </section>
  );
}

let read: Promise<View | null> | null = null;
export function Standing() {
  const load = useServerFn(loadStanding);
  const [view, setView] = useState<View | null | undefined>(undefined);
  useEffect(() => {
    let alive = true;
    read ??= load().catch(() => null);
    read.then((v) => { if (!v) read = null; if (alive) setView(v); });
    return () => { alive = false; };
  }, [load]);
  // The held height is the drawn card's, so what stands below does not jump when it lands.
  if (view === undefined) return <p className="min-h-[72rem] text-sm text-muted sm:min-h-[48rem]" data-standing-hold="">Reading what the tests say…</p>;
  if (view === null) return <p className="text-sm text-muted">What the tests say could not be read just now. The list below still can.</p>;
  return <StandingCard view={view} year={new Date().toISOString().slice(0, 4)} />;
}
