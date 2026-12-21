// The Federal Register as GovInfo prints it (govinfo.server.ts): a one-line "New in the Federal Register today" for
// the News tab and a "Federal actions" list for the Strategic materials tab. Context only: nothing here is scored.
import { useServerFn } from "@tanstack/react-start";
import { useFeed } from "@/components/feed-panel";
import { loadGovInfoFn, type FrDoc } from "@/lib/govinfo.functions";
import { TOPIC_WORDS, pdWord } from "@/lib/govinfo";

const day = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });

function docName(d: FrDoc): string {
  if (d.cls !== "PRESDOCU") return d.title;
  const kind = pdWord(d.pdType);
  return `${kind}${d.pdNumber ? ` ${d.pdNumber}` : ""}: ${d.title}`;
}

/** News tab: the newest Federal Register issue's presidential documents, in one short line. */
export function FederalRegisterToday() {
  const v = useFeed(useServerFn(loadGovInfoFn), 30 * 60_000);
  // tabs25: two lines (five on a phone) are kept while it is read; it pushed the headlines 111 px down on a phone.
  if (v === undefined) return <p className="mt-2 min-h-[6.5rem] text-sm text-muted sm:min-h-[2.75rem]" data-register-hold="">Reading the Federal Register…</p>;
  if (!v?.today) return null;
  const { date, docs } = v.today;
  return (
    <p className="mt-2 text-sm">
      <span className="font-medium">New in the Federal Register ({day(date)}):</span>{" "}
      {docs.length === 0 ? (
        <span className="text-muted">no executive orders, proclamations or other presidential documents in this issue.</span>
      ) : (
        docs.slice(0, 4).map((d, i) => (
          <span key={d.id}>
            {i > 0 && " · "}
            <a href={d.url} target="_blank" rel="noreferrer" className="hover:underline">
              {docName(d)}
            </a>
            {d.signed ? <span className="text-muted"> (signed {day(d.signed)})</span> : null}
          </span>
        ))
      )}
      {docs.length > 4 && <span className="text-muted"> and {docs.length - 4} more</span>}
      <span className="text-xs text-muted"> · GovInfo, read every 2 hours on weekdays; reading only, never a signal.</span>
    </p>
  );
}

/** Strategic materials tab: Defense Production Act, Section 232 and critical-minerals documents of the last 60 days. */
export function FederalActions() {
  const v = useFeed(useServerFn(loadGovInfoFn), 30 * 60_000);
  return (
    <section>
      <h3 className="text-base font-semibold">Federal actions</h3>
      <p className="text-xs text-muted">
        Presidential documents, rules and notices in the Federal Register that name the Defense Production Act, Section 232 (imports and national security) or critical minerals, newest first, from GovInfo. Context only: none of them is counted in the table above or tested as a sign for a share price.
      </p>
      {v === undefined && <p className="mt-2 text-sm text-muted">Reading the Federal Register…</p>}
      {v === null && <p className="mt-2 text-sm text-muted">The Federal Register list could not be read just now.</p>}
      {v?.note && <p className="mt-2 text-xs text-muted">{v.note}</p>}
      {v && v.federalActions.length === 0 && !v.note && <p className="mt-2 text-sm text-muted">No such document in the issues read so far.</p>}
      {v && v.federalActions.length > 0 && (
        <ul className="mt-2 divide-y divide-border text-sm">
          {v.federalActions.map((d) => (
            <li key={d.id} className="py-2">
              <a href={d.url} target="_blank" rel="noreferrer" className="hover:underline">
                {docName(d)}
              </a>
              <p className="mt-0.5 font-mono text-xs text-muted">
                {day(d.date)}
                {d.cite ? ` · ${d.cite}` : ""}
                {d.agencies.length ? ` · ${d.agencies[d.agencies.length - 1]}` : ""}
                {" · "}
                {d.topics.filter((t) => t !== "presidential").map((t) => TOPIC_WORDS[t]).join(", ")}
              </p>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
