// sent3: the short part "what people are saying" at the head of an asset's page block: how many outside views in seven
// days, which way, the main reasons for and against with a link each, and what the price did before them. No score, no
// advice. The rules are in src/lib/views; only classes that passed their one judging are shown.
import { beforeSaid, leanSaid, moveBefore, NOT_SHOWN_TO_PREDICT, viewsLine, type Side, type ViewLine, type ViewsPart } from "@/lib/views/part";

const day = (iso: string) => new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });

function Line({ v }: { v: ViewLine }) {
  return (
    <>
      <a href={v.url} target="_blank" rel="noreferrer noopener" className="underline-offset-2 hover:underline">{v.title}</a>
      <span className="block text-xs text-muted">{v.who && v.who !== v.outlet ? `${v.who}${v.kind ? ` (${v.kind})` : ""}, in ${v.outlet}` : v.outlet} · {day(v.at)}</span>
    </>
  );
}
function SideList({ side, title, tone }: { side: Side; title: string; tone: string }) {
  return (
    <div>
      <h4 className={`text-sm font-medium ${tone}`}>{title}: {side.n}</h4>
      {side.n === 0 ? <p className="text-sm text-muted">Nobody.</p> : (
        <ul className="mt-1 space-y-2 text-sm">
          {side.reasons.map((r) => <li key={r.reason}><span className="font-medium">Because of {r.said}</span>{r.n > 1 && <span className="text-muted"> ({r.n})</span>}<br /><Line v={r.line} /></li>)}
          {side.others.map((o) => <li key={o.url}><Line v={o} /></li>)}
        </ul>
      )}
    </div>
  );
}
export function OutsideViews({ part, closes }: { part: ViewsPart; closes?: ReadonlyArray<readonly [string, number]> | null }) {
  const before = part.enough && closes ? beforeSaid(moveBefore(closes, part.times), part.total) : null;
  return (
    <div className="mt-2 rounded-lg border border-border px-3 py-2" data-outside-views>
      <p className="text-sm"><span className="font-medium">{viewsLine(part)}</span> {leanSaid(part)}</p>
      {part.enough && part.lean && (
        <div className="mt-2 grid gap-3 sm:grid-cols-2">
          <SideList side={part.up} title="Good for the price" tone="text-up" />
          <SideList side={part.down} title="Bad for the price" tone="text-down" />
        </div>
      )}
      {before && <p className="mt-2 text-sm" data-outside-views-before>{before}</p>}
      <p className="mt-2 text-xs text-muted">{NOT_SHOWN_TO_PREDICT} Read from headlines by word rules; checked against an AI reader, not a person: right {part.rightOf.right} times in {part.rightOf.n}.</p>
    </div>
  );
}
