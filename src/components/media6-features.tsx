// media6: the asset's stored sentiment features under "News and sentiment": the 7-day level, its 24-hour change, how
// today's stories compare with the asset's own usual, and the three headlines that moved the level most, with links.
// Every number is a stored row (entity_sentiment_features, written once a day before the open). Untested: shown as
// context with its registered test. Theme colours only.
import { TestLink } from "@/components/ui/site-link";
import { featuresLine, M6_TEST_ID } from "@/lib/media6/entity";
import type { S3Features } from "@/lib/sentiment3";

const when = (iso: string) => new Date(iso).toLocaleString("en-US", { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "UTC", hour12: false }) + " UTC";

export function Media6Features({ features, compact = false }: { features: S3Features | null | undefined; compact?: boolean }) {
  if (!features) return null;
  const f = features;
  return (
    <div className={`${compact ? "mt-1" : "mt-2"} text-xs`} data-media6-features>
      <p>
        <span className="font-medium">News score (as of {when(f.asOf)}): </span>
        {featuresLine(f)}.{" "}
        <span className="ml-1 inline-block rounded border border-border px-1 py-px align-[1px] text-[10px] font-medium uppercase tracking-wide text-muted" title="Whether this score says anything about the next move is a registered test that has not been judged: until then it is context, not a call.">
          untested
        </span>
      </p>
      <p className="text-muted">
        {f.stories7d} stor{f.stories7d === 1 ? "y" : "ies"} from {f.sources7d} outlet{f.sources7d === 1 ? "" : "s"} in 7 days; copies of one story counted once; outlets weighted by a fixed reliability list. Read by {f.reader === "rules-v3" ? "the site's headline rules" : f.reader}.
      </p>
      {f.drivers.length > 0 && (
        <>
          <p className="mt-1 font-medium">Headlines driving it</p>
          <ul data-media6-drivers>
            {f.drivers.slice(0, 3).map((d) => (
              <li key={d.url} className="border-t border-border py-1 first:border-t-0">
                <a href={d.url} target="_blank" rel="noreferrer noopener" className="underline-offset-2 hover:underline">
                  {d.title}
                </a>
                <span className="block text-[11px] text-muted">
                  {d.outlet} · {when(d.at)} · <span className={d.stance === "positive" ? "text-up" : d.stance === "negative" ? "text-down" : ""}>{d.stance}</span>
                </span>
              </li>
            ))}
          </ul>
        </>
      )}
      {!compact && (
        <p className="text-[11px] text-muted">
          Test: <TestLink id={M6_TEST_ID} />
        </p>
      )}
    </div>
  );
}
