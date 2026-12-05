import { useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { Fold } from "@/components/ui/fold";
import { loadAttentionView, type AttentionView } from "@/lib/attention.functions";

const ok = (x: number | null | undefined): x is number => typeof x === "number" && Number.isFinite(x);
const whole = (x: number | null | undefined) => (ok(x) ? Math.round(x).toLocaleString("en-US") : "–");
const times = (x: number | null | undefined) => (ok(x) ? `${x >= 10 ? x.toFixed(0) : x.toFixed(1)} times` : "–");
const tone = (x: number | null | undefined) => (ok(x) ? `${x > 0 ? "+" : ""}${x.toFixed(1)}` : "–");
const day = (iso: string | null | undefined) => {
  const t = iso ? Date.parse(iso.length === 10 ? `${iso}T12:00:00Z` : iso) : NaN;
  return Number.isFinite(t) ? new Date(t).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" }) : "–";
};
const when = (iso: string | null | undefined) => {
  const t = iso ? Date.parse(iso) : NaN;
  return Number.isFinite(t) ? new Date(t).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) : "–";
};
const toneWord = (x: number | null | undefined) => (!ok(x) ? "" : x > 1 ? "leaning positive" : x < -1 ? "leaning negative" : "close to neutral");

/** Daily views as a small line, oldest on the left. Drawn only from finite numbers. */
function Sparkline({ values, label }: { values: number[]; label: string }) {
  const xs = values.filter((v) => Number.isFinite(v));
  if (xs.length < 2) return null;
  const w = 240;
  const h = 44;
  const max = Math.max(...xs);
  const min = Math.min(...xs);
  const span = max - min || 1;
  const points = xs.map((v, i) => `${((i / (xs.length - 1)) * (w - 4) + 2).toFixed(1)},${(h - 3 - ((v - min) / span) * (h - 6)).toFixed(1)}`).join(" ");
  return (
    <svg viewBox={`0 0 ${w} ${h}`} role="img" aria-label={label} className="mt-2 h-11 w-full max-w-[240px] text-fg">
      <polyline points={points} fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" strokeLinecap="round" />
    </svg>
  );
}

function Stat({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div>
      <dt className="text-xs text-muted">{label}</dt>
      <dd className="font-mono text-lg font-semibold">{value}</dd>
      {sub && <dd className="text-xs text-muted">{sub}</dd>}
    </div>
  );
}

/** How many people read the company's Wikipedia article, and how much news GDELT counted and how it was worded. Display only. */
export function AttentionCard({ symbol, name }: { symbol: string; name: string }) {
  const fetchView = useServerFn(loadAttentionView);
  const [view, setView] = useState<AttentionView | null | undefined>(undefined);
  useEffect(() => {
    let alive = true;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let again = 0;
    setView(undefined);
    const read = () =>
      fetchView({ data: { symbol, name } })
        .then((v) => {
          if (!alive) return;
          // A failed re-read keeps what is on screen.
          setView((old) => v ?? old ?? null);
          // The headlines are read on a second pass, once, a few seconds on.
          if (v?.headlinesPending && again < 1) {
            again += 1;
            timer = setTimeout(read, 7000);
          }
        })
        .catch(() => alive && setView((old) => old ?? null));
    read();
    return () => {
      alive = false;
      if (timer) clearTimeout(timer);
    };
  }, [fetchView, symbol, name]);
  const v = view?.views ?? null;
  const n = view?.news ?? null;
  return (
    <section className="rounded-xl border border-border bg-surface p-4">
      <h2 className="text-lg font-semibold">Attention and news tone</h2>
      <p className="mt-1 text-xs text-muted">How many people read {name || symbol}'s Wikipedia article, and how much news was counted about it and how that news was worded. Facts about the recent past, not a forecast.</p>
      {view === undefined && <p className="mt-2 text-sm text-muted">Reading page views and the news count…</p>}
      {view === null && <p className="mt-2 text-sm text-muted">Attention and news tone did not load.</p>}
      {view && (
        <>
          <div className="mt-3">
            <h3 className="text-sm font-medium">Wikipedia page views</h3>
            {view.article && (
              <p className="mt-1 text-xs text-muted">
                Article matched to this company:{" "}
                <a href={view.article.url} target="_blank" rel="noopener noreferrer" className="underline underline-offset-2">
                  {view.article.title}
                </a>
                . If that is the wrong article, ignore these figures.
              </p>
            )}
            {view.wikiNote && <p className="mt-1 text-xs text-muted">{view.wikiNote}{view.wikiPausedUntil ? ` It will try again after ${when(view.wikiPausedUntil)}.` : ""}</p>}
            {v && (
              <>
                <dl className="mt-2 grid grid-cols-2 gap-x-4 gap-y-2 sm:grid-cols-3">
                  <Stat label={`Views on ${day(v.latest.day)}, the newest full day`} value={whole(v.latest.n)} />
                  <Stat label="Last 7 days against its usual" value={times(v.times)} sub={`${whole(v.avg7)} a day, against ${whole(v.avg30)} a day over the 30 days before`} />
                  <Stat label="Busiest day in the last 60" value={whole(v.busiest.n)} sub={day(v.busiest.day)} />
                </dl>
                <Sparkline values={v.series.map((d) => d.n)} label={`Daily page views, ${day(v.series[0]?.day)} to ${day(v.latest.day)}`} />
                <p className="text-xs text-muted">Daily views by people (not automated readers), {day(v.series[0]?.day)} to {day(v.latest.day)}.</p>
              </>
            )}
          </div>
          <div className="mt-4 border-t border-border pt-3">
            <h3 className="text-sm font-medium">News count and tone</h3>
            {view.newsNote && <p className="mt-1 text-xs text-muted">{view.newsNote}{view.newsPausedUntil ? ` It will try again after ${when(view.newsPausedUntil)}.` : ""}</p>}
            {n && (
              <>
                <dl className="mt-2 grid grid-cols-2 gap-x-4 gap-y-2 sm:grid-cols-3">
                  <Stat label="Articles a day, last 7 days" value={whole(n.perDay7)} sub={`against ${whole(n.perDay30)} a day over the last 30`} />
                  <Stat label="Average tone, last 7 days" value={tone(n.tone7)} sub={toneWord(n.tone7)} />
                  <Stat label="Average tone, last 30 days" value={tone(n.tone30)} sub={toneWord(n.tone30)} />
                </dl>
                <p className="mt-2 text-xs text-muted">
                  Tone is GDELT's automated score of how positive or negative the wording is; around zero is neutral. Counted over {n.days} full {n.days === 1 ? "day" : "days"} to {day(n.through)}, for articles that use the exact name "{view.name}".
                </p>
              </>
            )}
            {view.headlinesPending && <p className="mt-2 text-xs text-muted">The newest headlines are read a few seconds after the count, one request at a time.</p>}
            {view.headlines.length > 0 && (
              <Fold summary="Newest headlines" hint={`${view.headlines.length} most recent GDELT found`} className="mt-3" inset>
                <ul className="space-y-2">
                  {view.headlines.map((h) => (
                    <li key={h.url}>
                      <a href={h.url} target="_blank" rel="noopener noreferrer nofollow" className="underline underline-offset-2">
                        {h.title}
                      </a>
                      <span className="text-xs text-muted">
                        {" "}
                        · {h.source ?? "–"} · {day(h.seen)}
                      </span>
                    </li>
                  ))}
                </ul>
                <p className="mt-2 text-xs text-muted">A match on the name, not a judgement that the article is about this company or matters to it.</p>
              </Fold>
            )}
          </div>
          {view.readAt && <p className="mt-3 text-xs text-muted">Newest read {when(view.readAt)}; each part is kept six hours.</p>}
        </>
      )}
      <div className="mt-3 space-y-1 text-xs text-muted">
        <p>Attention and tone are facts about the recent past. Published research mostly finds that news tone tells little about later prices, and no test on this site has shown that page views or tone predict the price. Not advice.</p>
        <p>Why it can mislead: the article match and the news match are made on the company's name, so a common name picks up unrelated pages and stories; a spike in readers can follow a price move as easily as come before one.</p>
        <p>Sources: Wikimedia page views and GDELT. Google Trends is not included because it has no official feed.</p>
      </div>
    </section>
  );
}
