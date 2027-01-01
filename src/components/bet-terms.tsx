// "Before you trust this bet" (kpm4): what must happen, who decides, a tie, a called-off event, a missing figure, early
// close, and when the money is settled. Every quoted line is the exchange's own sentence (bet-terms.ts); a point the
// rules held do not cover is named as such, never filled in. Used by the opened market and the opened question.
import { moneyLine, termLines, type Terms } from "@/lib/plain/bet-terms-words";
import type { PairKind } from "@/lib/bet-terms";

const VENUE: Record<string, string> = { kalshi: "Kalshi", polymarket: "Polymarket" };

export function BetTerms({ venue, terms: read, closesAt, clash, of, url, reading, rule }: { venue: string; terms: Terms | null | undefined; closesAt: string | null; clash?: string[]; /** Whose rule this is, on a question with several outcomes. */ of?: string; url?: string; /** True while the listing is being read; the stored sentence stands until then. */ reading?: boolean; rule?: string | null }) {
  const v = VENUE[venue] ?? "the exchange";
  // The listing could not be read at all: the sentence the row came with is still its stored rule.
  const terms: Terms | null = read ?? (rule ? { v: 1, must: rule, cut: true } : null);
  const said = terms ? termLines(terms) : null;
  if (reading) return rule ? <p className="text-sm"><span className="font-medium">What must happen:</span> {rule}</p> : null;
  return (
    <section aria-label="Before you trust this bet" data-bet-terms="" className="rounded-lg border border-border px-3 py-2 text-sm">
      <h4 className="font-medium">Before you trust this bet{of ? <span className="font-normal text-muted"> · {of}</span> : null}</h4>
      {clash?.length ? (
        <ul className="mt-1 space-y-1 text-warn" data-clash="">
          {clash.map((c) => <li key={c}>{c}</li>)}
        </ul>
      ) : null}
      <dl className="mt-1 space-y-1.5">
        {said?.lines.map((l) => (
          <div key={l.name}>
            <dt className="text-xs text-muted">{l.name}</dt>
            <dd className="break-words">{l.quoted ? `“${l.text}”` : l.text}</dd>
          </div>
        ))}
        <div>
          <dt className="text-xs text-muted">When the money is settled</dt>
          <dd suppressHydrationWarning>{moneyLine(venue, terms ?? null, closesAt)}</dd>
        </div>
      </dl>
      <p className="mt-1.5 text-xs text-muted">
        {!said ? `No rule of this bet is stored here${url ? "" : `; read it on ${v}`}.` : said.unsaid.length ? `${terms?.cut ? "Only the start of the rules is stored, and it does not say" : "The rules we hold do not say"}: ${said.unsaid.join("; ")}.` : "The rules we hold cover every point asked here."} Quoted lines are {v}&apos;s own words, picked out by the site; the full rules on {url ? <a href={url} target="_blank" rel="noreferrer" className="text-primary underline">{v} ↗</a> : v} decide.
      </p>
    </section>
  );
}

/** The short mark on a line: the name and the rule that pays say different things (kpm4 on the market's line; kpm5 on every list). The sentences are read in full once the line is opened. */
export const RuleMark = ({ clash }: { clash: string[] | undefined }) => (clash?.length ? <span className="text-warn" title={clash.join(" ")} data-rule-mark="">· name and rule differ</span> : null);

/** What two exchanges' stored rules show to be different about the same bet. */
export function PairRules({ diff, kind }: { diff: string[] | undefined; kind?: PairKind }) {
  if (!diff) return <span className="text-muted">The rules may differ: they could not be set side by side here.</span>;
  if (!diff.length) return <span className="text-muted">No difference was seen in the rules stored for both; that is not proof they settle alike.</span>;
  // kpm5: a later stated close is not another bet; it is said, and not in the colour of a warning about what pays.
  if (kind === "close") return <span className="text-muted" data-pair-diff="close">No difference was seen in what the two pay on. {diff.join(" ")}</span>;
  // kpm192: a point left open is not a difference seen; it is what keeps the two from being called one bet.
  if (kind === "open") return <span className="text-muted" data-pair-diff="open">Not shown to be the same bet. {diff.join(" ")}</span>;
  return <span className="text-warn" data-pair-diff={kind ?? ""}>{kind === "pays" ? "These are two different bets" : "The stored rules differ"}: {diff.join(" ")}</span>;
}
