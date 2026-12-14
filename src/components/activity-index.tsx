import { useServerFn } from "@tanstack/react-start";
import { Block, Empty, FeedCard, SourceLine, day, fixed, ok, signed, tone, useFeed } from "@/components/feed-bits";
import { loadActivityIndexView, type ActivityIndexView } from "@/lib/activity-index.functions";
import { INDEED_CREDIT, INDEED_PAGE, WEI_CREDIT, WEI_PAGE, type IndexTrail } from "@/lib/outside/activity-feeds";
import { expectedCadenceMs } from "@/lib/feed-classes";

function Row({ label, t, unit = "", d = 1 }: { label: string; t: IndexTrail | null; unit?: string; d?: number }) {
  const diff = (b: { value: number } | null | undefined) => (t && b && ok(b.value) ? t.latest.value - b.value : null);
  return (
    <tr className="border-t border-border">
      <td className="py-1 pr-2">{label}</td>
      <td className="py-1 pr-2 text-right font-mono">{t ? `${fixed(t.latest.value, d)}${unit}` : "–"}</td>
      <td className="py-1 pr-2 text-right text-xs text-muted">{t ? day(t.latest.date) : "–"}</td>
      <td className={`py-1 pr-2 text-right font-mono text-xs ${tone(diff(t?.fourWeeksAgo))}`}>{signed(diff(t?.fourWeeksAgo), d)}</td>
      <td className={`py-1 text-right font-mono text-xs ${tone(diff(t?.yearAgo))}`}>{signed(diff(t?.yearAgo), d)}</td>
    </tr>
  );
}

function Recent({ t, d = 1 }: { t: IndexTrail | null; d?: number }) {
  if (!t || t.recent.length < 2) return null;
  return <p className="mt-1 font-mono text-xs text-muted">{t.recent.map((p) => `${day(p.date, false)} ${fixed(p.value, d)}`).join(" · ")}</p>;
}

/** Indeed's job postings index and the Dallas Fed's Weekly Economic Index. Context only. */
export function ActivityIndex() {
  const read = useServerFn(loadActivityIndexView);
  const view = useFeed<ActivityIndexView>(read, 30 * 60_000);
  return (
    <FeedCard title="Weekly activity gauges: job postings and the Weekly Economic Index" blurb="Two weekly reads on the real economy that arrive ahead of the monthly reports: how many jobs are advertised, and a weekly index scaled like yearly GDP growth.">
      {!view ? (
        <Empty view={view} what="the weekly gauges" />
      ) : (
        <>
          <Block title="Job postings on Indeed (US, 1 Feb 2020 = 100, seasonally adjusted)">
            <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="text-xs text-muted">
                <tr>
                  <th className="py-1 pr-2 font-normal" />
                  <th className="py-1 pr-2 text-right font-normal">Latest</th>
                  <th className="py-1 pr-2 text-right font-normal">Day</th>
                  <th className="py-1 pr-2 text-right font-normal">Four weeks</th>
                  <th className="py-1 text-right font-normal">A year</th>
                </tr>
              </thead>
              <tbody>
                <Row label="All postings" t={view.indeed?.total ?? null} />
                <Row label="New postings (up in the last week)" t={view.indeed?.fresh ?? null} />
              </tbody>
            </table>
            </div>
            <Recent t={view.indeed?.total ?? null} />
            <SourceLine source="Indeed Hiring Lab" href={INDEED_PAGE} readAt={view.meta.indeed.readAt} every={expectedCadenceMs("activity-index:indeed")} note={view.meta.indeed.note} extra={`${INDEED_CREDIT} Postings on one site, not a count of all jobs.`} />
          </Block>
          <Block title="Weekly Economic Index (Dallas Fed)">
            <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="text-xs text-muted">
                <tr>
                  <th className="py-1 pr-2 font-normal" />
                  <th className="py-1 pr-2 text-right font-normal">Latest</th>
                  <th className="py-1 pr-2 text-right font-normal">Week</th>
                  <th className="py-1 pr-2 text-right font-normal">Four weeks</th>
                  <th className="py-1 text-right font-normal">A year</th>
                </tr>
              </thead>
              <tbody>
                <Row label="Index (about % yearly growth)" t={view.wei} d={2} />
              </tbody>
            </table>
            </div>
            <Recent t={view.wei} d={2} />
            <SourceLine source="Federal Reserve Bank of Dallas" href={WEI_PAGE} readAt={view.meta.wei.readAt} every={expectedCadenceMs("activity-index:dallas-wei")} note={view.meta.wei.note} extra={WEI_CREDIT} />
          </Block>
        </>
      )}
    </FeedCard>
  );
}
