// Sections 4 and 5 of every Kalshi and Polymarket event card (owner 2026-12-08: "a section where it says what the media
// is saying for each bet and make sure they're good articles also"; "point out overall market sentiment").
//   4 · What the media is saying   stored headlines that are about this event and from a reliable source, with the
//                                  reason each is here; counts against the event's own usual; the tone of the wording.
//   5 · Market sentiment           what the money is doing, from the stored exchange data.
// Two separate readings, never one number, then one neutral sentence setting them side by side. Both are context: the
// forward test 2026-12-08-bet-media-forward decides whether either says anything the price does not. Everything is
// read from stored rows by the page's one request; nothing here asks an outside host.
//
// Round 2 (betsmedia2, 2026-12-09): section 4 has TWO TIERS so it is never just empty: "About this question" (the
// strict matcher) and "Background: about the people and topic in it" (labelled, at most three, never counted). When
// both are empty it says what was searched and which sources would cover the question. Section 5 opens with "What
// outside sources say" (the same question on other venues, labelled proxies, or why nothing prices it). The bet's own
// page shows the SAME two components (MediaSection here, OutsideStored in bet-outside-stored.tsx).
import type { CardReading } from "@/lib/bet-media/media.server";
import type { BackgroundArticle, MediaRead, Searched, ShownArticle } from "@/lib/bet-media/read";
import { OutsideStored } from "@/components/bet-outside-stored";
import { mediaChip, staleReading } from "@/lib/bet-media/read";
import { marketChip } from "@/lib/bet-media/sentiment";
import { tierTitle } from "@/lib/bet-media/quality";
import { fmtSigned } from "@/components/ui/format";
import { Fold } from "@/components/ui/fold";
import { OutsideViewSection } from "@/components/bet-outside-view";
import { STANCE_BAR, STANCE_MEASURED } from "@/lib/bet-media/stance";
import { MoodLine } from "@/components/mood-line";
import { coverageWords } from "@/lib/plain/say-b";

const TEST_NOTE = "Context only: whether coverage or its tone says anything the price does not is being recorded forward (tests 2026-12-08-bet-media-forward, 2026-12-09-bet-media-forward-v2, 2026-12-13-bet-media-forward-v3, 2026-12-14-bet-media-forward-v4 and 2026-12-14-bet-media-forward-v5, one per matcher version) and has not been judged.";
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

const STANCE_WORD = { yes: "supports yes", no: "supports no", neutral: "neutral" } as const;
const STANCE_TONE = { yes: "border-up/50 text-up", no: "border-down/50 text-down", neutral: "border-border text-muted" } as const;
const STANCE_CHECK = `Read from the headline alone by fixed rules; on ${STANCE_MEASURED.holdout.pairs} hand-labelled pairs the rules were not written from, they were right ${Math.round(STANCE_MEASURED.holdout.accuracy * 100)} times in 100 ("supports yes" was right about ${Math.round((STANCE_MEASURED.holdout.yes.precision ?? 0) * 10)} times in 10 on a held-out sample of ${STANCE_MEASURED.holdout.yes.called} such calls, "supports no" about ${Math.round((STANCE_MEASURED.holdout.no.precision ?? 0) * 10)} times in 10 on ${STANCE_MEASURED.holdout.no.called}). One person labelled the sample.`;

/** One story's stance toward the outcome in focus, with the words that decided it on hover. "Unclear" when the rules' measured accuracy is under the bar. `focusId` undefined = no stance to show. */
function StanceTag({ a, focusId, reliable }: { a: ShownArticle; focusId: string | null | undefined; reliable: boolean }) {
  if (focusId === undefined) return null;
  const st = a.stance?.find((x) => x.o === focusId);
  if (!st) return null;
  if (!reliable) return <span title={`Unclear: the stance rules did not reach ${Math.round(STANCE_BAR * 100)} in 100 on the labelled check, so no story is called for or against.`} className="ml-1.5 inline-block rounded border border-border px-1 py-px align-[1px] text-[10px] font-medium uppercase tracking-wide text-muted">unclear</span>;
  return (
    <span title={`${st.cue ? `"${st.cue}": ` : ""}${st.why}. ${STANCE_CHECK}`} className={`ml-1.5 inline-block rounded border px-1 py-px align-[1px] text-[10px] font-medium uppercase tracking-wide ${STANCE_TONE[st.s]}`}>
      {STANCE_WORD[st.s]}
    </span>
  );
}

function Headline({ a, focusId, reliable = true }: { a: ShownArticle; focusId?: string | null; reliable?: boolean }) {
  return (
    <li className="py-1.5">
      <a href={a.url} target="_blank" rel="noreferrer" className="block leading-snug hover:text-primary hover:underline">
        <Badge a={a} />
        {a.title} <span aria-hidden="true" className="text-xs text-muted">↗</span>
      </a>
      <p className="mt-0.5 text-[12px] text-muted" suppressHydrationWarning>
        {a.outlet} · {when(a.at)}
        <StanceTag a={a} focusId={focusId} reliable={reliable} />
        {a.also.length > 0 && <span title={a.also.join(", ")}> · +{a.also.length} {a.also.length === 1 ? "outlet" : "outlets"}</span>}
        {a.label && <span> · {a.label}</span>} · {a.reason}
        {a.clause ? `; ${a.clause}` : ""}
      </p>
    </li>
  );
}

function BackgroundLine({ a }: { a: BackgroundArticle }) {
  return (
    <li className="py-1.5">
      <a href={a.url} target="_blank" rel="noreferrer" className="block leading-snug hover:text-primary hover:underline">
        <span className="mr-1.5 inline-block rounded border border-border px-1 py-px align-[1px] text-[10px] font-medium uppercase tracking-wide text-muted">Background</span>
        {a.title} <span aria-hidden="true" className="text-xs text-muted">↗</span>
      </a>
      <p className="mt-0.5 text-[12px] text-muted" suppressHydrationWarning>
        {a.outlet} · {when(a.at)} · about {a.entity}; not about this bet
      </p>
    </li>
  );
}

/** Tier 2: stories about the people and topic in the question, labelled, never counted. */
function Background({ list }: { list: BackgroundArticle[] }) {
  if (!list.length) return null;
  return (
    <div className="mt-2">
      <p className="text-[12px] font-medium text-muted">Background: about the people and topic in it (not about this bet)</p>
      <ul className="divide-y divide-border">
        {list.map((a) => (
          <BackgroundLine key={a.url} a={a} />
        ))}
      </ul>
    </div>
  );
}

/** The empty state: why there is nothing, what was searched, and which sources would cover it. */
function SearchedNote({ s, notNews }: { s: Searched | undefined; notNews: boolean }) {
  if (!s) return null;
  const off = s.off.slice(0, 6);
  return (
    <div className="mt-1 text-[12px] text-muted">
      {!notNews && (
        <p>
          Searched {s.headlines > 0 ? `${s.headlines.toLocaleString("en-US")} stored headlines` : "the stored headlines"} of the last {s.days} days for {s.names.length ? s.names.slice(0, 5).join(", ") : "this question's subject"}
          {s.question ? ` and ${s.question}` : ""}: none is about this question.
        </p>
      )}
      {s.asks && (
        <p>
          {s.asks.length
            ? `This question's own searches: ${s.asks.slice(0, 4).map((a) => `${a.reader} on ${a.day.slice(5)} for ${a.query} (${a.status != null && a.status !== 200 ? `answered ${a.status}` : a.found === 0 ? "nothing came back" : `${a.found} ${a.found === 1 ? "headline" : "headlines"} came back; none has passed the relevance and quality rules so far`})`).join("; ")}.`
            : "This question has not had its own search yet: questions with no coverage are searched a few each run, price jumps and the most traded first."}
        </p>
      )}
      <p>Read now: {s.on.slice(0, 12).join(", ")}{s.on.length > 12 ? ` and ${s.on.length - 12} more` : ""}.</p>
      {off.length > 0 && <p>Sources that would cover this and are not read: {off.map((o) => `${o.name} (${o.why})`).join("; ")}.</p>}
    </div>
  );
}

/** betsmedia4: how many good stories, the newest one's day, and "Few outside sources cover this question" below three. */
function CoverageCount({ m }: { m: MediaRead }) {
  const n = m.state === "coverage" ? (m.nWindow ?? m.n14) : 0;
  return (
    <p className={`mt-0.5 text-[12px] ${n < 3 ? "font-medium text-muted" : "text-muted"}`} suppressHydrationWarning>
      {coverageWords({ n, days: m.windowDays ?? 14, newest: m.newest ?? null, nowMs: Date.now() })}
    </p>
  );
}

/**
 * Section 4: what the media is saying about this event. ONE component for the event cards and the bet's own page:
 * tier 1 "About this question", tier 2 labelled background, and an empty state that says what was searched.
 */
export function MediaSection({ media: m, heading = true, focusId }: { media: MediaRead | null | undefined; heading?: boolean; /** The outcome the card's outside view is about: stance is shown toward it. Left out: the reading's first. */ focusId?: string | null }) {
  const background = m?.background ?? [];
  const stance = (focusId !== undefined ? m?.stance?.find((x) => x.outcomeId === focusId) : undefined) ?? m?.stance?.[0];
  const reliable = stance?.balance.reliable ?? true;
  const tagFor = stance ? stance.outcomeId : undefined;
  const stale = m ? staleReading(m.at, Date.now()) : null;
  return (
    <section aria-label="What the media is saying">
      {heading && <p className="text-xs font-semibold uppercase tracking-wider text-muted">4 · What the media is saying</p>}
      {stale && (
        <p className="mt-0.5 text-[12px] font-medium text-muted" suppressHydrationWarning>
          {stale}
        </p>
      )}
      {m && <CoverageCount m={m} />}
      {!m ? (
        <p className="mt-0.5 text-[13px] text-muted">The stored coverage could not be read just now.</p>
      ) : m.state === "not-news" || m.state === "none" ? (
        <>
          <p className="mt-0.5 text-[13px] text-muted">{m.summary}</p>
          <Background list={background} />
          <SearchedNote s={m.searched} notNews={m.state === "not-news"} />
        </>
      ) : (
        <>
          <p className="mt-0.5 text-[13px]">{m.summary}</p>
          {m.state === "coverage" && m.mood !== undefined && <MoodLine mood={m.mood} state={m.state} />}
          {m.state === "coverage" && <p className="mt-1 text-[12px] font-medium text-muted">About this question</p>}
          {m.state === "coverage" && (
            <p className="mt-0.5 text-[12px] text-muted">
              {m.spike ? "A spike against this event's own usual" : `This event's usual is ${m.usual == null ? "not known yet" : `${m.usual.toFixed(1)} a day`}`}. Tone is the wording of the headlines, not the truth of anything.
            </p>
          )}
          {m.state === "coverage" && stance && (
            <p className="mt-1 rounded-md bg-surface-2 px-2 py-1 text-[12px]" title={STANCE_CHECK}>
              <span className="font-medium">Stance toward {stance.outcomeId == null ? "Yes" : `"${stance.label}"`}:</span> {stance.balance.line} <span className="text-muted">Stance is whether a headline's report supports yes or no on this outcome, not its tone; hover a tag for the words that decided it.</span>
            </p>
          )}
          <ul className="mt-1 divide-y divide-border">
            {m.shown.map((a) => (
              <Headline key={a.url} a={a} focusId={tagFor} reliable={reliable} />
            ))}
          </ul>
          {m.more.length > 0 && (
            <Fold summary={`${m.more.length} more matched ${m.more.length === 1 ? "story" : "stories"}`} className="-mx-4">
              <ul className="divide-y divide-border px-4 pb-2">
                {m.more.map((a) => (
                  <Headline key={a.url} a={a} focusId={tagFor} reliable={reliable} />
                ))}
              </ul>
            </Fold>
          )}
          <Background list={background} />
          {m.state === "older" && <SearchedNote s={m.searched} notNews={false} />}
          <p className="mt-1 text-[11px] text-muted" suppressHydrationWarning>
            Headlines the site already stores, matched by naming this event's subject and its question; read {when(m.at)}. Background stories are never counted. {TEST_NOTE}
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
      {reading?.outside && (
        <div className="mt-2 rounded-md border border-border px-2 py-1.5">
          <OutsideStored outside={reading.outside} compact heading="What outside sources say" priceOf={(id) => s.rows.find((r) => r.id === id)?.price ?? null} />
        </div>
      )}
      {reading?.view && (
        <div className="mt-2 rounded-md border border-border px-2 py-1.5">
          <OutsideViewSection view={reading.view} voices={reading.voices} compact />
        </div>
      )}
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
                  <td className={`px-4 py-0.5 text-right font-mono ${tone(r.week)}`}>{r.week == null ? <span className="font-sans text-[11px] text-muted" title="The 7-day change needs a stored daily mark of this outcome from 5 to 9 days ago.">no mark a week ago</span> : points(r.week)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="mt-1 text-[12px] text-muted">
        {s.openInterest != null ? `Open interest ${Math.round(s.openInterest).toLocaleString("en-US")}${s.openInterestChange != null ? ` (${s.openInterestChange >= 0 ? "up" : "down"} ${Math.abs(Math.round(s.openInterestChange * 100))}% on ${s.beforeDay})` : ""}. ` : ""}
        {s.dollarsChange == null ? "Volume and open-interest changes show once the site has an earlier daily record of this event. " : ""}
        {s.volume ? `Volume against usual: ${s.volume.ratio >= 10 ? Math.round(s.volume.ratio) : s.volume.ratio.toFixed(1)} times this event's own usual day (${s.volume.word}; mean of ${s.volume.days} earlier daily records). ` : "Volume against usual: not known yet (fewer than 3 earlier daily records of this event). "}
        {s.book ? `Top of the book: ${Math.round(s.book.bidSize).toLocaleString("en-US")} to buy, ${Math.round(s.book.askSize).toLocaleString("en-US")} to sell, an imbalance of ${s.book.imbalance > 0 ? "+" : ""}${s.book.imbalance.toFixed(2)} on a scale from −1 (all selling) to +1 (all buying); one level only. ` : "Order book: no resting sizes are stored for the leading outcome. "}
        {s.news ? `Price and news: ${s.news.word} (half of the day's move was made ${Math.abs(s.news.hours) < 0.05 ? "at the same time as" : `${Math.abs(s.news.hours).toFixed(1)} h ${s.news.hours < 0 ? "before" : "after"}`} the day's first matched story). ` : "Price and news: nothing to compare (the price did not move 3 points in the day, or no matched story is dated in it). "}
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
