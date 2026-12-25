// Free sources round 1 (2026-12-24): the new readings on the tab each one feeds, with its source and read time (the
// figure's own hover names both). A reader with nothing kept shows nothing here, so no page grows words it cannot
// fill; Data status says why. Context only: none of these feeds a score or a pick.
import { useServerFn } from "@tanstack/react-start";
import { Block, SourceLine, fixed, useFeed, when } from "@/components/feed-bits";
import { loadSrc1View, type Src1View } from "@/lib/src1.functions";
import { expectedCadenceMs } from "@/lib/feed-classes";
import { s1ById } from "@/lib/src1/catalog";
import { CFLMI_PAGE, monthWords, SLEEPER_PAGE, type SleeperTrendRow } from "@/lib/src1/parse";

function useS1(): Src1View | null | undefined {
  const read = useServerFn(loadSrc1View);
  return useFeed<Src1View>(read, 15 * 60_000);
}
const credit = (id: string) => s1ById(id)?.credit ?? id;
const hover = (id: string, readAt: string | null) => `${credit(id)}; read ${readAt ? when(readAt) : "never"}`;

/** Economy tab: the Chicago Fed's real-time forecast of the coming BLS unemployment rate. */
export function ChicagoFedLabour() {
  const v = useS1();
  const l = v?.labour;
  const latest = l?.data?.latest;
  if (!l || !latest || latest.forecast == null) return null;
  const prev = l.data?.previous;
  return (
    <Block title="Chicago Fed: unemployment rate forecast">
      <p className="text-sm">
        Forecast of the BLS unemployment rate for {monthWords(latest.month)}: <span className="font-mono font-semibold" title={`${hover("cflmi", l.readAt)}${latest.report ? `; ${latest.report} release` : ""}${latest.weekEnding ? `, data to the week ending ${latest.weekEnding}` : ""}${latest.flow != null ? `; the bank's flow-consistent rate ${fixed(latest.flow, 2)}%` : ""}`}>{fixed(latest.forecast, 2)}%</span>
        {prev?.forecast != null ? <span className="text-muted"> ({monthWords(prev.month)}: {fixed(prev.forecast, 2)}%)</span> : null}.
      </p>
      {latest.layoffs != null || latest.hiring != null ? (
        <p className="mt-0.5 text-xs text-muted">
          {latest.layoffs != null ? <>Layoffs and other separations rate {fixed(latest.layoffs, 2)}%</> : null}
          {latest.layoffs != null && latest.hiring != null ? "; " : null}
          {latest.hiring != null ? <>hiring rate for unemployed workers {fixed(latest.hiring, 2)}%</> : null}.
        </p>
      ) : null}
      <p className="mt-1 text-xs text-muted">The bank's own forecast, published twice a month before the jobs report. Context beside the price: this site draws no chance from it.</p>
      <SourceLine source={credit("cflmi")} href={CFLMI_PAGE} readAt={l.readAt} every={expectedCadenceMs("feed:s1-cflmi")} note={l.note} />
    </Block>
  );
}

const who = (r: SleeperTrendRow) => `${r.name ?? `player ${r.id}`}${r.position || r.team ? ` (${[r.position, r.team].filter(Boolean).join(", ")})` : ""}`;

/** NFL tab injury section: the players fantasy managers add and drop most on Sleeper in the last 24 hours. */
export function SleeperTrending() {
  const v = useS1();
  const t = v?.trending;
  const add = (t?.data?.add ?? []).slice(0, 10);
  const drop = (t?.data?.drop ?? []).slice(0, 10);
  if (!t || (!add.length && !drop.length)) return null;
  const list = (rows: SleeperTrendRow[], verb: string) => (
    <ul className="mt-0.5 space-y-0.5 text-xs">
      {rows.map((r) => (
        <li key={`${verb}-${r.id}`} title={hover("sleeper", t.readAt)}>
          {who(r)}: <span className="font-mono">{r.count.toLocaleString("en-US")}</span> {verb}
          {r.injury ? <span className="text-down"> · Sleeper lists {r.injury}</span> : null}
        </li>
      ))}
    </ul>
  );
  return (
    <div className="mt-3 border-t border-border pt-2">
      <p className="text-sm font-medium">Most added and dropped on Sleeper, last 24 hours</p>
      <div className="grid gap-3 sm:grid-cols-2">
        {add.length ? <div><p className="text-xs text-muted">Added</p>{list(add, "adds")}</div> : null}
        {drop.length ? <div><p className="text-xs text-muted">Dropped</p>{list(drop, "drops")}</div> : null}
      </div>
      <p className="mt-1 text-xs text-muted">Fantasy managers moving fast on a player is a quick read of role news (an injury ahead, a new starter); it is a count of moves, not a forecast. Untested, in no score.</p>
      <SourceLine source={credit("sleeper")} href={SLEEPER_PAGE} readAt={t.readAt} every={expectedCadenceMs("feed:s1-sleeper-trending")} note={t.note} />
    </div>
  );
}
