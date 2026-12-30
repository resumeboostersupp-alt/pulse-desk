// "Where our sentiment comes from" (sent1, 2026-12-30): the sources by kind, on or off, and when each was last read.
// Closed until opened, and only then read. No mood figure stands here.
import { useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { Fold } from "@/components/ui/fold";
import { ReadAt } from "@/components/ui/read-at";
import { ReadFailed } from "@/components/ui/states";
import { loadSentimentWhere } from "@/lib/voices/where.functions";
import { NOT_READ, STATE_SAID, type WhereRow } from "@/lib/voices/where";

export function SentimentWhere() {
  return (
    <Fold summary="Where our sentiment comes from" hint="each source, on or off, and how fresh" className="mt-3" inset lazy>
      <WhereList />
    </Fold>
  );
}
function WhereList() {
  const load = useServerFn(loadSentimentWhere);
  const [got, setGot] = useState<{ rows: WhereRow[]; unavailable: string | null } | null>(null);
  useEffect(() => {
    let live = true;
    load().then((r) => live && setGot(r)).catch(() => live && setGot({ rows: [], unavailable: "The page could not reach the site." }));
    return () => { live = false; };
  }, [load]);
  if (!got) return <p className="text-xs text-muted">Reading the sources...</p>;
  if (got.unavailable) return <ReadFailed what="The list of sources" detail={got.unavailable} />;
  const kinds = [...new Set(got.rows.map((r) => r.kind))];
  return (
    <div className="space-y-3 text-sm" data-sentiment-where>
      {kinds.map((kind) => (
        <div key={kind}>
          <h4 className="t-label text-muted">{kind}</h4>
          <ul className="mt-1 divide-y divide-border">
            {got.rows.filter((r) => r.kind === kind).map((r) => (
              <li key={r.name} className="flex flex-wrap items-baseline justify-between gap-x-3 py-1.5">
                <span><span className="font-medium">{r.name}</span><span className="text-muted">: {r.gives}</span></span>
                <span className="text-xs text-muted">{STATE_SAID[r.state]}{r.at && <>, <ReadAt at={r.at} /></>}</span>
              </li>
            ))}
          </ul>
        </div>
      ))}
      <p className="text-xs text-muted">Posts are counted without names, and their words are deleted within three days. {NOT_READ}</p>
    </div>
  );
}
