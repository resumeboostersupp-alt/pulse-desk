// Sections 4 and 5 of every Kalshi and Polymarket event card (owner 2026-12-08: "a section where it says what the media
// is saying for each bet and make sure they're good articles also"; "point out overall market sentiment").
//   4 · What the media is saying   stored headlines that are about this event and from a reliable source, with the
//                                  reason each is here; counts against the event's own usual; the tone of the wording.
//   5 · Market sentiment           what the money is doing, from the stored exchange data.
// Two separate readings, never one number, then one neutral sentence setting them side by side. Both are context: the
// forward test 2026-12-08-bet-media-forward decides whether either says anything the price does not. Everything is
// read from stored rows by the page's one request; nothing here asks an outside host.
import type { CardReading } from "@/lib/bet-media/media.server";
import type { MediaRead, ShownArticle } from "@/lib/bet-media/read";
import { mediaChip } from "@/lib/bet-media/read";
import { marketChip } from "@/lib/bet-media/sentiment";
import { tierTitle } from "@/lib/bet-media/quality";
import { fmtSigned } from "@/components/ui/format";
import { Fold } from "@/components/ui/fold";

const TEST_NOTE = "Context only: whether coverage or its tone says anything the price does not is being recorded forward (test 2026-12-08-bet-media-forward) and has not been judged.";
const when = (iso: string) => {
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return "time not given";
  return new Date(t).toLocaleString("en-US", { timeZone: "America/New_York", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) + " ET";
};
const points = (x: number | null) => (x == null || !Number.isFinite(x) ? "–" : fmtSigned(Math.round(x * 100), 0));
const tone = (x: number | null) => {
  const d = x == null || !Number.isFinite(x) ? 0 : Math.round(x * 100);
  return d > 0 ? "text-up" : d < 0 ? "text-down" : "text-muted";
};

function Badge({ a }: { a: ShownArticle }) {
  const word = a.official ? "Official" : `Tier ${a.tier}`;
  return (
    <span title={tierTitle(a.tier, a.official)} className={`mr-1.5 inline-block rounded border px-1 py-px align-[1px] text-[10px] font-medium uppercase tracking-wide ${a.official ? "border-primary/50 text-primary" : "border-border text-muted"}`}>
      {word}
    </span>
  );
}

function Headline({ a }: { a: ShownArticle }) {
  return (
    <li className="py-1.5">
      <a href={a.url} target="_blank" rel="noreferrer" className="block leading-snug hover:text-primary hover:underline">
        <Badge a={a} />
        {a.title} <span aria-hidden="true" className="text-xs text-muted">↗</span>
      </a>
      <p className="mt-0.5 text-[12px] text-muted" suppressHydrationWarning>
        {a.outlet} · {when(a.at)}
        {a.also.length > 0 && <span title={a.also.join(", ")}> · +{a.also.length} {a.also.length === 1 ? "outlet" : "outlets"}</span>}
        {a.label && <span> · {a.label}</span>} · {a.reason}
        {a.clause ? `; ${a.clause}` : ""}
      </p>
    </li>
  );
}

/** Section 4: what the media is saying about this event. */
export function MediaSection({ media: m, heading = true }: { media: MediaRead | null | undefined; heading?: boolean }) {
  return (
    <section aria-label="What the media is saying">
      {heading && <p className="text-xs font-semibold uppercase tracking-wider text-muted">4 · What the media is saying</p>}
      {!m ? (
        <p className="mt-0.5 text-[13px] text-muted">The stored coverage could not be read just now.</p>
      ) : m.state === "not-news" || m.state === "none" ? (
        <p className="mt-0.5 text-[13px] text-muted">{m.summary}</p>
      ) : (
        <>
          <p className="mt-0.5 text-[13px]">{m.summary}</p>
          {m.state === "coverage" && (
            <p className="mt-0.5 text-[12px] text-muted">
              {m.spike ? "A spike against this event's own usual" : `This event's usual is ${m.usual == null ? "not known yet" : `${m.usual.toFixed(1)} a day`}`}. Tone is the wording of the headlines, not the truth of anything.
            </p>
          )}
          <ul className="mt-1 divide-y divide-border">
            {m.shown.map((a) => (
              <Headline key={a.url} a={a} />
            ))}
          </ul>
          {m.more.length > 0 && (
            <Fold summary={`${m.more.length} more matched ${m.more.length === 1 ? "story" : "stories"}`} className="-mx-4">
              <ul className="divide-y divide-border px-4 pb-2">
                {m.more.map((a) => (
                  <Headline key={a.url} a={a} />
                ))}
              </ul>
            </Fold>
          )}
          <p className="mt-1 text-[11px] text-muted" suppressHydrationWarning>
            Headlines the site already stores, matched by naming this event's subject and its question; read {when(m.at)}. {TEST_NOTE}
          </p>
        </>
      )}
    </section>
  );
}

/** Section 5: what the money is doing, and the two readings side by side. */
export function SentimentSection({ reading }: { reading: CardReading | undefined }) {
  const s = reading?.market;
  if (!s) return null;
  return (
    <section aria-label="Market sentiment">
      <p className="text-xs font-semibold uppercase tracking-wider text-muted">5 · Market sentiment</p>
      <p className="mt-0.5 text-[13px]">{s.line}</p>
      {s.rows.length > 0 && (
        <div className="-mx-4 mt-1 overflow-x-auto">
          <table className="w-full min-w-[20rem] text-left text-[12px] tabular-nums">
            <caption className="sr-only">Price changes of the leading outcomes, in points</caption>
            <thead className="text-muted">
              <tr>
                <th className="px-4 py-0.5 font-normal">Outcome</th>
                <th className="px-2 py-0.5 text-right font-normal">1 h</th>
                <th className="px-2 py-0.5 text-right font-normal">24 h</th>
                <th className="px-4 py-0.5 text-right font-normal">7 d</th>
              </tr>
            </thead>
            <tbody>
              {s.rows.map((r) => (
                <tr key={r.id} className="border-t border-border">
                  <td className="max-w-[12rem] truncate px-4 py-0.5" title={r.label}>{r.label}</td>
                  <td className={`px-2 py-0.5 text-right font-mono ${tone(r.hour)}`}>{points(r.hour)}</td>
                  <td className={`px-2 py-0.5 text-right font-mono ${tone(r.day)}`}>{points(r.day)}</td>
                  <td className={`px-4 py-0.5 text-right font-mono ${tone(r.week)}`}>{points(r.week)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="mt-1 text-[12px] text-muted">
        {s.openInterest != null ? `Open interest ${Math.round(s.openInterest).toLocaleString("en-US")}${s.openInterestChange != null ? ` (${s.openInterestChange >= 0 ? "up" : "down"} ${Math.abs(Math.round(s.openInterestChange * 100))}% on ${s.beforeDay})` : ""}. ` : ""}
        {s.dollarsChange == null ? "Volume and open-interest changes show once the site has an earlier daily record of this event. " : ""}
        {s.book ? `Top of the book: ${Math.round(s.book.bidSize).toLocaleString("en-US")} to buy, ${Math.round(s.book.askSize).toLocaleString("en-US")} to sell (one level only). ` : ""}
        Changes are in points of chance, from the site's stored quotes.
      </p>
      {reading && <p className="mt-1.5 rounded-md bg-surface-2 px-2 py-1 text-[13px]">{reading.beside}</p>}
    </section>
  );
}

/** The compact chip for a bet row elsewhere: "media ↑ · market flat". */
export function ReadingChip({ reading }: { reading: Pick<CardReading, "media" | "market"> | null | undefined }) {
  if (!reading) return null;
  return (
    <span title={`${reading.media.summary} ${reading.market.line} ${TEST_NOTE}`} className="inline-flex items-center whitespace-nowrap rounded-full border border-border px-2 py-0.5 text-xs text-muted">
      {mediaChip(reading.media)} · {marketChip(reading.market)}
    </span>
  );
}
