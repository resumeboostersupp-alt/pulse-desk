// The news-signal card (sentiment4 stage d) on the market tabs: mood indices, the biggest mood and buzz movers, and each
// registered signal's test status. Context only: every reading is "not tested yet" until its test is judged. Theme
// colours only; never a pick, an order or a size.
import { useServerFn } from "@tanstack/react-start";
import { useFeed } from "@/components/feed-panel";
import { TestLink } from "@/components/ui/site-link";
import { loadSignalsBoard } from "@/lib/sentiment4/board.functions";
import type { SignalsBoard } from "@/lib/sentiment4/signals.server";

const CLASS = { e: "Stocks and funds", c: "Coins", f: "Futures", x: "Currencies" } as const;
const SIGNAL_NAME = { S1: "Media mood", S2: "New-story stance", S3: "Mood when buzz is high" } as const;
const signed = (x: number | null) => (x == null ? "–" : `${x > 0 ? "+" : x < 0 ? "−" : ""}${Math.abs(x)}`);
const Badge = ({ text }: { text: string }) => <span className="rounded border border-border px-1 text-[10px] font-medium uppercase tracking-wide">{text}</span>;

export function NewsSignals({ cls = "e" }: { cls?: "e" | "c" | "f" | "x" }) {
  const read = useServerFn(loadSignalsBoard);
  const v = useFeed<SignalsBoard | { failed: string }>(() => read({ data: { cls } }).catch(() => null), 15 * 60_000);
  if (v === undefined) return <p className="min-h-[60rem] text-[12px] text-muted sm:min-h-[23rem]">Reading the news signals…</p>;
  if (v == null) return <p className="text-[12px] text-muted">No daily sentiment record is kept yet; the first is written after a session closes.</p>;
  if ("failed" in v) return <p className="text-[12px] text-muted">{v.failed}</p>;
  const ic = v.tests.ic?.cells ?? [];
  return (
    <section className="rounded-xl border border-border bg-surface px-4 py-3" aria-label="News signals">
      <p className="text-xs text-muted">
        From the daily record of {v.day}{v.earlierDay ? `, against ${v.earlierDay}` : ""}. Mood is the count-weighted stance of independent stories (−100 to +100); buzz is this week's stories against the name's own usual week. <Badge text="not tested yet" />
      </p>
      <div className="mt-2 flex flex-wrap gap-2 text-[12px]">
        {v.byClass.map((r) => (
          <span key={r.key} className="rounded-lg border border-border px-2 py-1">
            {CLASS[r.key as keyof typeof CLASS]}: mood {signed(r.mood)} <span className="text-muted">({r.n} names, {r.stories} stories)</span>
          </span>
        ))}
      </div>
      {v.bySector.length > 0 && <p className="mt-2 text-[11px] text-muted">By sector: {v.bySector.map((r) => `${r.key} ${signed(r.mood)} (${r.n})`).join(" · ")}.</p>}
      <div className="mt-3 grid gap-4 md:grid-cols-2">
        <div>
          <h3 className="text-[13px] font-medium">Biggest mood changes</h3>
          {v.moodMovers.length ? (
            <ul className="text-[12px]">
              {v.moodMovers.map((m) => (
                <li key={m.symbol} className="py-0.5">
                  <span className="font-medium">{m.symbol}</span> <span className="text-muted">{m.name}</span>: {signed(m.media)} ({signed(m.change)})
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-[12px] text-muted">Needs two records with a mood for the same name.</p>
          )}
        </div>
        <div>
          <h3 className="text-[13px] font-medium">Most buzz against their own usual week</h3>
          {v.buzzMovers.length ? (
            <ul className="text-[12px]">
              {v.buzzMovers.map((m) => (
                <li key={m.symbol} className="py-0.5">
                  <span className="font-medium">{m.symbol}</span> <span className="text-muted">{m.name}</span>: {m.last7} stories, {m.buzz?.toFixed(1)}× usual{m.dispersion != null ? `, new stories ${m.dispersion > 0.5 ? "split" : "mostly agree"}` : ""}
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-[12px] text-muted">Needs three earlier records per name before buzz can be measured.</p>
          )}
        </div>
      </div>
      <div className="mt-3 text-[12px]">
        <h3 className="text-[13px] font-medium">Tested status</h3>
        <ul>
          {(["S1", "S2", "S3"] as const).map((s) => {
            const c5 = ic.find((c) => c.signal === s && c.horizon === 5);
            return (
              <li key={s}>
                {SIGNAL_NAME[s]}: <Badge text="not tested yet" /> {c5 ? `${c5.sessions} graded sessions so far (60 needed)` : "no graded session yet"} · <TestLink id="2026-12-14-sentiment4-asset-ic" />
              </li>
            );
          })}
          <li>
            News events (ratings, guidance, legal, FDA, contracts): <Badge text="not tested yet" /> {v.tests.eventsWritten} events on {v.tests.eventDays} sessions kept · <TestLink id="2026-12-14-sentiment4-event-study" />
          </li>
        </ul>
      </div>
    </section>
  );
}
