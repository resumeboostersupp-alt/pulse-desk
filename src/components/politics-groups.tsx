import { useMemo, useState } from "react";
import { chancePct } from "@/components/ui/bet-format";
import { useServerFn } from "@tanstack/react-start";
import type { Politics } from "@/lib/odds.functions";
import { loadPoliticsExtraFn } from "@/lib/politics-extra.functions";
import { groupPolitics, pollLinesFor, type PollAverages } from "@/lib/politics-groups";
import { UNTESTED, dash, nyDay, useFeed, when } from "@/components/feed-panel";
import { ReadAt } from "@/components/ui/read-at";
import { Fold } from "@/components/ui/fold";

// The site's one chance format (betsread): an open leader at 99.6% read "100%".
const pc = (p: number | null | undefined) => (p == null || !Number.isFinite(p) ? dash : chancePct(p));

/** A small price line (0 to 100%), oldest at the left. */
export function PriceSpark({ points, label }: { points: number[]; label: string }) {
  if (points.length < 2) return <span className="text-xs text-muted">{dash}</span>;
  const w = 96;
  const h = 24;
  const lo = Math.min(...points);
  const hi = Math.max(...points);
  const span = Math.max(0.02, hi - lo);
  const d = points.map((p, i) => `${i ? "L" : "M"}${((i / (points.length - 1)) * w).toFixed(1)},${(h - 2 - ((p - lo) / span) * (h - 4)).toFixed(1)}`).join(" ");
  const up = points[points.length - 1] >= points[0];
  return (
    <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`} role="img" aria-label={label} className="shrink-0">
      <title>{label}</title>
      <path d={d} fill="none" strokeWidth={1.5} className={up ? "stroke-up" : "stroke-down"} />
    </svg>
  );
}

/**
 * tabs11: the polling average the site has kept each day (bets8's poll_daily: the plain mean of the polls it held that
 * day, written once a day, never rewritten), one line per answer, with its as-of date. Display only: a poll share is not
 * a chance of winning, and nothing here is tested.
 */
export function PollAveragesBlock({ averages }: { averages: PollAverages | null | undefined }) {
  const label = (type: string, subject: string) => (type === "approval" ? `Approval${subject ? `: ${subject}` : ""}` : type === "generic-ballot" ? "Generic ballot" : type);
  return (
    <div className="border-t border-border px-4 py-3" data-poll-averages="">
      <h3 className="text-sm font-medium">Polling average, kept by day</h3>
      <p className="mt-0.5 text-xs text-muted">
        The plain average of the published polls the site held each day (VoteHub, newest per pollster in the last 30 days), written once a day and never rewritten, so the line shows what could be known on each day. A poll share is not a chance of winning. {UNTESTED}
      </p>
      {averages === undefined ? (
        <p className="mt-1 text-sm text-muted">Reading…</p>
      ) : averages === null ? (
        <p className="mt-1 text-sm text-muted">– The kept averages could not be read just now.</p>
      ) : !averages.lines.length ? (
        <p className="mt-1 text-sm text-muted">– No day kept yet: the first is written after the site's next poll read.</p>
      ) : (
        <>
          <p className="mt-1 text-xs text-muted">As of {nyDay(averages.asOf ?? "")}: {averages.days} {averages.days === 1 ? "day" : "days"} kept{averages.days < 2 ? "; the line draws from the second day" : ""}.</p>
          <ul className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2">
            {averages.lines.map((l) => {
              const last = l.points[l.points.length - 1];
              const first = l.points[0];
              return (
                <li key={`${l.type}|${l.subject}|${l.choice}`} className="flex items-center justify-between gap-3 rounded-lg border border-border px-3 py-2">
                  <div className="min-w-0">
                    <p className="truncate text-xs text-muted">{label(l.type, l.subject)}</p>
                    <p className="text-sm"><span className="font-medium">{l.choice}</span> <span className="font-mono">{last.pct.toFixed(1)}%</span></p>
                    <p className="text-xs text-muted">{last.polls} {last.polls === 1 ? "poll" : "polls"}, newest ended {nyDay(last.newest)}{l.points.length > 1 ? ` · ${first.pct.toFixed(1)}% on ${nyDay(first.day)}` : ""}</p>
                  </div>
                  <PriceSpark points={l.points.map((p) => p.pct / 100)} label={`${label(l.type, l.subject)}, ${l.choice}: the kept daily average from ${first.pct.toFixed(1)}% to ${last.pct.toFixed(1)}%`} />
                </li>
              );
            })}
          </ul>
        </>
      )}
    </div>
  );
}

/** How many questions of a group are drawn before it is opened (most traded first). */
const GROUP_FIRST = 25;

/** Politics tab: every listed question grouped by race or topic, with price history, volume, venue gap and close; polls below. */
export function PoliticsGroups({ data }: { data: Politics | null }) {
  const read = useServerFn(loadPoliticsExtraFn);
  const extra = useFeed(read, 30 * 60_000);
  const groups = useMemo(() => (data ? groupPolitics([...data.kalshi, ...data.poly], data.matches) : []), [data]);
  const hist = new Map((extra?.history.data ?? []).map((h) => [h.slug, h]));
  // bets9 item 5: the kept daily poll average beside each approval and generic-ballot question, with its source and date.
  const polls = (title: string) => pollLinesFor(title, extra?.averages);
  // bets9 item 4: each group shows its first GROUP_FIRST questions (most traded first) until opened; the phone page was
  // 39,493 px before any fold on 2026-12-20 (live check), with every question of every group drawn.
  const [opened, setOpened] = useState<ReadonlySet<string>>(new Set());
  if (!data) return null;
  return (
    <section className="rounded-xl border border-border bg-surface">
      <div className="border-b border-border px-4 py-3">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-sm font-medium">Every listed question, by race or topic</h2>
          {data.readAt ? <ReadAt at={data.readAt} every="10 min" /> : null}
        </div>
        <p className="text-xs text-muted">
          Grouped by words in the title. The 30-day line is the leading name's Polymarket price, twice a day (Polymarket's own price history; Kalshi's history is not read on this tab, so Kalshi rows show "–"). The gap is against the same name on the other venue where the two questions were paired; they are worded differently and can settle differently. No registered test of a politics pick has passed, so nothing here is a pick.
        </p>
        {extra?.history.note ? <p className="mt-1 text-xs text-muted">{extra.history.note}</p> : null}
      </div>
      {groups.length === 0 && <p className="px-4 py-4 text-sm text-muted">– No political questions loaded from either venue just now.</p>}
      <div className="divide-y divide-border">
        {groups.map((g) => (
          <div key={g.group} className="px-4 py-3">
            <h3 className="text-xs uppercase tracking-wider text-muted">{g.label} ({g.fields.length})</h3>
            <ul className="mt-1 divide-y divide-border">
              {(opened.has(g.group) ? g.fields : g.fields.slice(0, GROUP_FIRST)).map((f) => {
                const lead = [...f.outcomes].sort((a, b) => b.p - a.p)[0];
                const h = f.venue === "Polymarket" ? hist.get(f.id) : undefined;
                return (
                  <li key={`${f.venue}-${f.id}`} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 py-2 sm:grid-cols-[minmax(0,1fr)_6.5rem_auto]">
                    <div className="min-w-0">
                      <p className="truncate text-sm" title={f.title}>{f.title}</p>
                      <p className="font-mono text-xs text-muted" suppressHydrationWarning>
                        {f.venue} · {lead ? `${lead.name} ${pc(lead.p)}` : dash}
                        {Number.isFinite(f.volume) && f.volume > 0 ? (f.venue === "Kalshi" ? ` · ${Math.round(f.volume).toLocaleString("en-US")} contracts/day` : ` · $${Math.round(f.volume).toLocaleString("en-US")}/day`) : ""}
                        {` · closes ${f.closes ? `${nyDay(f.closes)} (New York date)` : dash}`}
                        {f.gap ? <span className={Math.abs(f.gap.pts) >= 5 ? "text-primary" : ""}>{` · ${f.gap.name} ${f.gap.pts >= 0 ? "+" : "−"}${Math.abs(f.gap.pts)} pts vs ${f.gap.other}`}</span> : ""}
                      </p>
                      {polls(f.title) ? <p className="text-xs text-muted" data-question-polls="">Poll average beside it (not a chance of winning): {polls(f.title)!.map((l) => l.text).join(" · ")}</p> : null}
                      {h ? (
                        <p className="text-xs text-muted">
                          Settles by: {h.resolutionSource ? <span className="break-all">{h.resolutionSource}</span> : <a className="hover:text-primary hover:underline" href={`https://polymarket.com/event/${encodeURIComponent(f.id)}`} target="_blank" rel="noreferrer">the rules on Polymarket</a>}
                        </p>
                      ) : null}
                    </div>
                    <div className="hidden sm:block">
                      {h?.spark ? <PriceSpark points={h.spark.points} label={`${h.name}: ${pc(h.spark.first)} on ${nyDay(h.spark.from)} to ${pc(h.spark.last)} on ${nyDay(h.spark.to)}`} /> : <span className="text-xs text-muted">{dash}</span>}
                    </div>
                    <div className="text-right font-mono text-xs text-muted">
                      {h?.spark ? <>{h.name.length > 14 ? `${h.name.slice(0, 13)}…` : h.name}<br />{pc(h.spark.first)} → {pc(h.spark.last)}</> : dash}
                    </div>
                  </li>
                );
              })}
            </ul>
            {g.fields.length > GROUP_FIRST && !opened.has(g.group) ? (
              <button type="button" className="mt-1 text-xs text-primary hover:underline" onClick={() => setOpened((o) => new Set([...o, g.group]))}>
                Show all {g.fields.length} questions in {g.label} ({g.fields.length - GROUP_FIRST} more, less traded)
              </button>
            ) : null}
          </div>
        ))}
      </div>
      <PollAveragesBlock averages={extra === undefined ? undefined : extra?.averages ?? null} />
      <div className="border-t border-border px-4 py-3">
        <Fold summary="Recent polls" hint="VoteHub's public list: approval and the generic ballot" inset>
          <p className="text-xs text-muted">
            Published polls only, newest per pollster in the last 30 days, with field dates and sample sizes; partisan and internal polls are left out. A poll share is not a chance of winning. {UNTESTED}{" "}
            {extra?.polls.readAt ? <ReadAt at={extra.polls.readAt} every="6 h" from="poll-average" /> : null}
          </p>
          {extra === undefined && <p className="mt-1 text-sm text-muted">Reading…</p>}
          {extra?.polls.note ? <p className="mt-1 text-xs text-muted">{extra.polls.note}</p> : null}
          {extra && !extra.polls.data?.polls.length && <p className="mt-1 text-sm text-muted">– No poll from the allowed free source in the last 30 days (or it was not read just now).</p>}
          {extra?.polls.data?.polls.length ? (
            <div className="mt-2 overflow-x-auto">
              <table className="w-full min-w-[520px] text-left text-xs">
                <thead className="text-muted">
                  <tr><th className="py-1 pr-2 font-normal">Poll</th><th className="py-1 pr-2 font-normal">Pollster</th><th className="py-1 pr-2 text-right font-normal">Ended</th><th className="py-1 pr-2 text-right font-normal">Sample</th><th className="py-1 font-normal">Answers</th></tr>
                </thead>
                <tbody>
                  {extra.polls.data.polls.map((p, i) => (
                    <tr key={`${p.type}-${p.pollster}-${i}`} className="border-t border-border">
                      <td className="py-1 pr-2">{p.type === "approval" ? `Approval: ${p.subject || dash}` : "Generic ballot"}</td>
                      <td className="py-1 pr-2">{p.url ? <a href={p.url} target="_blank" rel="noreferrer" className="hover:text-primary hover:underline">{p.pollster}</a> : p.pollster}</td>
                      <td className="py-1 pr-2 text-right font-mono">{nyDay(p.end)}</td>
                      <td className="py-1 pr-2 text-right font-mono">{p.sample != null ? `${p.sample.toLocaleString("en-US")}${p.population ? ` ${p.population.toUpperCase()}` : ""}` : dash}</td>
                      <td className="py-1 font-mono">{p.answers.slice(0, 3).map((a) => `${a.choice} ${a.pct}%`).join(" · ")}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : null}
          <p className="mt-1 text-xs text-muted">Source: <a href="https://votehub.com/" target="_blank" rel="noreferrer" className="hover:text-primary hover:underline">VoteHub</a>{extra?.polls.readAt ? ` · read ${when(extra.polls.readAt)}` : ""}</p>
        </Fold>
      </div>
    </section>
  );
}
