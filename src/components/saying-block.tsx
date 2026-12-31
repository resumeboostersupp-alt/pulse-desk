// "What people are saying" (sentiment3, 2026-12-12): one block on every market page. Two columns that are never
// merged: EXPERTS (what positioned money, filers and analysts did) and PUBLIC AND MEDIA (what independent outlets
// wrote). Each shows its score, how many readings stand behind it, its trend, the few most informative items, and a
// fold with everything; one line says where the two part. Rules in src/lib/sentiment3.ts and src/lib/sentiment-core.
// Untested context: neither score has a passed test (both are registered forward tests), and nothing here is a call.
import { useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { loadSentiment3, type S3Item, type S3View } from "@/lib/sentiment3.functions";
import { BLEND_TEST_ID, MEDIA_TEST_ID } from "@/lib/sentiment3";
import { Pill, type PillTone } from "@/components/ui/pill";
import { Fold } from "@/components/ui/fold";
import { PhoneList } from "@/components/ui/phone-list";
import { Plain, TrustLine } from "@/components/plain/plain";
import { plainSaying } from "@/lib/sentiment3-plain";
import { Media6Features } from "@/components/media6-features";
import { NewsSentimentLine } from "@/components/news-sentiment-line";
import { viewEvidence } from "@/lib/sentiment5/score";
import { agreementForView } from "@/lib/sentiment7/agreement";
import { ReadFailed } from "@/components/ui/states";
import { OutsideViews } from "@/components/outside-views";

const TOPIC: Record<string, string> = { earnings: "Earnings", guidance: "Guidance", analyst: "Analyst action", legal: "Legal or regulatory", product: "Product", deal: "Deal or contract", financing: "Financing", management: "Management", macro: "Macro", supply: "Supply", security: "Security", holders: "Holders and flows", "price move": "Price move" };
const day = (iso: string | null) => (iso ? new Date(iso.length <= 10 ? `${iso}T12:00:00Z` : iso).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" }) : "–");
const signed = (n: number) => `${n > 0 ? "+" : n < 0 ? "−" : ""}${Math.abs(n)}`;
const tone = (n: number | null): PillTone => (n == null ? "muted" : n >= 20 ? "up" : n <= -20 ? "down" : "muted");
const age = (h: number | null) => (h == null ? "never read" : h < 1 ? "under an hour ago" : h < 48 ? `${Math.round(h)} hours ago` : `${Math.round(h / 24)} days ago`);

function StanceChip({ item }: { item: S3Item }) {
  const t: PillTone = item.stance === "positive" ? "up" : item.stance === "negative" ? "down" : "muted";
  const hover = `${item.stanceWhy}.${item.cues.length ? ` Words read: ${item.cues.join("; ")}.` : ""} A rule's reading of the headline, not a fact about the company.`;
  return <Pill tone={t} dot title={hover}>{item.stance}</Pill>;
}

function ItemLine({ item, showLevel = false, noTone = false }: { item: S3Item; showLevel?: boolean; /** sentiment7: no stance chip on a market whose headline matching is under the bar. */ noTone?: boolean }) {
  const topic = item.topics.find((t) => t !== "price move") ?? item.topics[0];
  return (
    <li className="border-t border-border py-2 first:border-t-0" data-saying-item>
      <a href={item.url} target="_blank" rel="noreferrer noopener" className="text-sm font-medium underline-offset-2 hover:underline">{item.title}</a>
      <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted">
        <span>{item.outlet}</span>
        <span title={item.voice === "media" ? `Outlet tier: ${item.tierWord}` : "Not media: shown, never counted in the media score"}>· {item.tierWord}</span>
        <span>· {day(item.at)}</span>
        {item.level === "about" && !noTone && <StanceChip item={item} />}
        {topic && <span className="rounded border border-border px-1.5 py-0.5">{TOPIC[topic] ?? topic}</span>}
        {item.analyst && <span>· {item.analyst}</span>}
        {item.alsoOn.length > 0 && <span title={item.alsoOn.join(", ")}>· also on {item.alsoOn.length} other{item.alsoOn.length === 1 ? "" : "s"}</span>}
        {showLevel && item.level !== "about" && <span title={item.levelWhy}>· {item.level === "mention" ? "only a mention" : "does not name it"}</span>}
        {!showLevel && item.levelWhy && <span data-saying-match>· matched: {item.levelWhy}</span>}
        {showLevel && item.level === "about" && !item.counted && <span title="Shown, not counted in the media score">· not counted</span>}
      </div>
    </li>
  );
}

function Score({ value, word, sub }: { value: number | null; word: string; sub: string }) {
  return (
    <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
      <span className={`text-2xl font-semibold tabular-nums ${value == null ? "text-muted" : value >= 20 ? "text-up" : value <= -20 ? "text-down" : ""}`}>{value == null ? "–" : signed(value)}</span>
      <span className="text-sm font-medium">{word}</span>
      <span className="text-xs text-muted">{sub}</span>
    </div>
  );
}

type Closes = ReadonlyArray<readonly [string, number]> | null;
export function SayingBlockView({ view, closes = null }: { view: S3View; /** The page's own daily closes, for the move before the views. */ closes?: Closes }) {
  const m = view.media;
  const e = view.experts;
  const live = e.blend.parts.filter((p) => p.value != null && !p.stale);
  const trend = m.score.trend;
  const staleReaders = view.readers.filter((r) => r.stale);
  // Plain reading: what it says, what it means, how much to trust it (both scores are untested forward tests).
  const line = plainSaying(view);
  // sentiment5: the media score's as-of (its newest counted story), stale guard and tested status.
  const ev = viewEvidence(view);
  const staleMedia = ev.n > 0 && ev.fresh.stale;
  // sentiment7 (no-lean rule): a market whose headline matching is under the bar shows no tone at all, only its stories.
  const noTone = m.tone && !m.tone.shown ? m.tone.line : null;
  // sentiment7: each other reading named against the media score, agreeing or disagreeing, never averaged.
  const agree = agreementForView(view);
  return (
    <section className="rounded-xl border border-border bg-surface" data-saying-block aria-label={`What people are saying about ${view.name}`}>
      <header className="px-4 pt-3">
        <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
          <h3 className="t-label text-muted">What people are saying</h3>
          <span className="text-xs" title="Neither score has a passed test. Both are registered forward tests; until one passes these are descriptions, not signals."><TrustLine trust={line.trust} compact /></span>
          <span className="text-xs text-muted">stored reads only · as of {day(view.at)}</span>
        </div>
        {/* sent3: who says what, and why, first; the block's limits moved to the fold at its foot. */}
        {view.views && <OutsideViews part={view.views} closes={closes} />}
        <Plain line={line} compact className="simple-only mt-2" />
        <p className="mt-1 text-sm" data-saying-disagree><span className="font-medium">Against the other readings: </span>{agree.line}</p>
      </header>
      <div className="mt-3 grid gap-px border-t border-border bg-border md:grid-cols-2">
        <div className="bg-surface px-4 py-3" data-saying-experts>
          <h4 className="t-label text-muted">Experts</h4>
          <Score value={e.blend.score} word={e.blend.score == null ? (live.length === 1 ? "one reading, no blend" : "no reading") : e.word} sub={`${live.length} of ${e.blend.parts.length} readings present · plain mean, each −100 to +100`} />
          {/* tabs28: a phone starts with the first two rows of each list; the scores above them are always whole. */}
          <PhoneList first={2} total={e.blend.parts.length} noun="expert readings" className="mt-2">
            {e.blend.parts.map((p) => (
              <li key={p.key} className="border-t border-border py-2 first:border-t-0" data-saying-part={p.key}>
                <div className="flex flex-wrap items-baseline gap-x-2">
                  <span className="text-sm font-medium">{p.label}</span>
                  {p.value != null && !p.stale && <Pill tone={tone(Math.round(p.value * 100))}>{signed(Math.round(p.value * 100))}</Pill>}
                  {p.stale && <Pill tone="muted" title="Too old to use: listed, left out of the blend">stale, left out</Pill>}
                  {p.value == null && !p.stale && <span className="text-xs text-muted">nothing to read</span>}
                  {p.asOf && <span className="ml-auto text-xs text-muted">as of {day(p.asOf)}</span>}
                </div>
                <p className="mt-0.5 text-xs text-muted">{p.detail}</p>
              </li>
            ))}
          </PhoneList>
          {e.analysts.length > 0 && (
            <div className="mt-2">
              <p className="text-xs font-medium text-muted">Analyst actions that reached a headline</p>
              <PhoneList first={2} total={e.analysts.length} noun="analyst actions">{e.analysts.map((a) => <li key={a.url} className="py-1 text-sm"><a href={a.url} target="_blank" rel="noreferrer noopener" className="underline-offset-2 hover:underline">{a.text}</a> <span className="text-xs text-muted">· {a.outlet} · {day(a.at)}</span></li>)}</PhoneList>
            </div>
          )}
          {e.company.length > 0 && (
            <div className="mt-2">
              <p className="text-xs font-medium text-muted">The company itself (its own releases; in no score)</p>
              <PhoneList first={2} total={e.company.length} noun="company releases">{e.company.map((c) => <li key={c.url} className="py-1 text-sm"><a href={c.url} target="_blank" rel="noreferrer noopener" className="underline-offset-2 hover:underline">{c.title}</a> <span className="text-xs text-muted">· {day(c.at)}</span></li>)}</PhoneList>
            </div>
          )}
          {e.notRead.map((n) => <p key={n} className="mt-2 text-xs text-muted">{n}</p>)}
          <p className="detail-only mt-2 text-xs text-muted">The blend is untested: registered as {BLEND_TEST_ID} before any outcome was read.</p>
        </div>
        <div className="bg-surface px-4 py-3" data-saying-media>
          <h4 className="t-label text-muted">Public and media</h4>
          <Score
            value={m.gate.shown ? m.score.score : null}
            word={noTone ? "no tone shown" : staleMedia ? "stale: mostly older news" : m.word}
            sub={`${m.counts.independent} independent stor${m.counts.independent === 1 ? "y" : "ies"} from ${m.score.outlets} outlet${m.score.outlets === 1 ? "" : "s"} in 37 days`}
          />
          {m.score.counted > 0 && !noTone && (
            <p className="mt-1 text-sm">
              The rule reads <span className="text-up">{m.score.up} leaning up</span>, <span className="text-down">{m.score.down} leaning down</span>, {m.score.flat} with no lean.
              {m.gate.shown && trend ? ` Last 7 days ${signed(trend.recent)} against ${signed(trend.prior)} in the 30 before (${signed(trend.change)}).` : ""}
              {m.gate.shown && !trend ? " Too few stories on one side of the week to give a trend." : ""}
              {m.gate.shown && m.score.capped ? " One outlet was held to 40% of the weight." : ""}
            </p>
          )}
          {m.moves && <NewsSentimentLine score={m.score.score} moves={m.moves} spread={m.spread} worded={m.gate.shown} testId={MEDIA_TEST_ID} evidence={ev} noTone={noTone} />}
          {noTone && !m.moves && <p className="mt-1 text-xs text-muted" data-saying-gate>{noTone}</p>}
          {!noTone && <Media6Features features={view.features} />}
          {m.stopped && <p className="mt-1 text-xs text-muted" data-saying-stopped>{m.stopped}</p>}
          {!m.gate.shown && !noTone && <p className="mt-1 text-xs text-muted" data-saying-gate>No score is worded: {m.gate.why}. The counts and stories are shown as the rule read them.</p>}
          {m.ownVoiceLine && <p className="mt-1 text-sm" data-saying-own>{m.ownVoiceLine}</p>}
          {m.picks.length > 0 ? (
            <PhoneList first={2} total={m.picks.length} noun="stories" className="mt-2">{m.picks.map((i) => <ItemLine key={i.url} item={i} noTone={!!noTone} />)}</PhoneList>
          ) : (
            <p className="mt-2 text-sm text-muted" data-saying-empty>
              {view.matched ? `No independent story about ${view.name} is stored. Looked for: ${m.lookedFor}` : m.lookedFor}
              {m.counts.stored > 0 ? ` ${m.counts.stored} stored headline${m.counts.stored === 1 ? "" : "s"} matched, none both about it and from a counted outlet.` : ""}
            </p>
          )}
          {m.crowd.map((c) => <p key={c.key} className="mt-2 text-xs text-muted"><span className="font-medium">{c.label}: </span>{c.detail}{c.asOf ? ` As of ${day(c.asOf)}.` : ""}</p>)}
          <p className="mt-2 text-xs text-muted">{m.publicNote}</p>
          <p className="detail-only mt-1 text-xs text-muted">The media score is untested: registered as {MEDIA_TEST_ID} before any outcome was read.</p>
        </div>
      </div>
      {staleReaders.length > 0 && (
        <p className="border-t border-border px-4 py-2 text-xs text-warn" data-saying-stale>
          {staleReaders.map((r) => `${r.name}: ${r.readAt ? `last read ${age(r.ageHours)}` : "never read"} (${r.note})`).join(" · ")}
        </p>
      )}
      <Fold lazy summary={`Everything read (${m.all.length} stored headline${m.all.length === 1 ? "" : "s"}) and how it is scored`} className="border-t border-border px-4 py-2">
        <ul className="text-xs text-muted" data-saying-limits>{view.limits.map((l) => <li key={l}>{l}</li>)}</ul>
        <p className="mt-1 text-xs text-muted">{m.lookedFor}</p>
        <p className="mt-1 text-xs text-muted">
          Of {m.counts.stored} stored: {m.counts.about} about it, {m.counts.mention} only mention it, {m.counts.unrelated} do not name it. Of those about it: {m.counts.independent} counted, {m.counts.company} the company's own releases, {m.counts.promoter} paid third-party releases, {m.counts.notCounted} from stock-pick and templated sites (shown, never counted).
        </p>
        <p className="mt-1 text-xs text-muted">Score: counted stories weigh 1.0, 0.6 or 0.3 by outlet tier, halve every 7 days, and no outlet with two or more stories carries over 40%; under three counted stories there is no score. {view.measured.stance} {view.measured.relevance} One labeller; 40 pairs are marked for the owner to spot-check.</p>
        {m.all.length > 0 && <ul className="mt-2">{m.all.map((i) => <ItemLine key={`${i.url}|${i.title}`} item={i} showLevel noTone={!!noTone} />)}</ul>}
        <ul className="mt-2 text-xs text-muted">{view.readers.map((r) => <li key={r.name}>{r.name}: {r.readAt ? `last read ${age(r.ageHours)}` : "never read"}. {r.note}.</li>)}</ul>
      </Fold>
    </section>
  );
}

/** One market page's block. Renders nothing until the stored read answers; says so when the store does not. */
export function SayingBlock({ symbol, kind, name, closes }: { symbol: string; kind: string; name?: string; closes?: Closes }) {
  const load = useServerFn(loadSentiment3);
  const [state, setState] = useState<{ key: string; view: S3View | null; unavailable: string | null } | null>(null);
  const key = `${kind}:${symbol}`;
  useEffect(() => {
    let live = true;
    void load({ data: { symbol, kind, name: name ?? null } })
      .then((r) => live && setState({ key, view: r.view, unavailable: r.unavailable }))
      .catch(() => live && setState({ key, view: null, unavailable: "The page could not reach the server." }));
    return () => {
      live = false;
    };
  }, [key, load, symbol, kind, name]);
  if (!state || state.key !== key) return null;
  if (state.unavailable) return <div className="rounded-xl border border-border bg-surface px-4 py-3" data-saying-block><ReadFailed what="What people are saying" detail={state.unavailable} /></div>;
  return state.view ? <SayingBlockView view={state.view} closes={closes} /> : null;
}
