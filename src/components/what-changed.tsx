// "What changed" on Today (insights round, stage C): the largest changes in the site's own readings between its two
// newest stored sessions, by kind, each linked to its evidence. Rules in src/lib/what-changed.ts; one stored read.
import { readWithin } from "@/components/client-watch";
import { failedWords } from "@/lib/deadline";
import { useServerFn } from "@tanstack/react-start";
import { loadWhatChanged, type WhatChanged } from "@/lib/what-changed.functions";
import type { ChangeGroup, ChangeItem } from "@/lib/what-changed";
import { marketLink, testLink, type GoDetail } from "@/lib/go-event";
import { SiteLink, TestLink } from "@/components/ui/site-link";
import { ReadAt } from "@/components/ui/read-at";
import { useVisiblePoll } from "@/lib/use-visible-poll";

const TONE = { up: "text-up", down: "text-down", muted: "text-muted" } as const;
const MARK = { up: "▲", down: "▼", muted: "·" } as const;
const target = (i: ChangeItem, g: ChangeGroup): GoDetail => (i.link.symbol ? marketLink(i.link.symbol) : i.link.test ? testLink(i.link.test) : { tab: i.link.tab ?? g.tab });

function Group({ g }: { g: ChangeGroup }) {
  return (
    <li className="border-t border-border px-4 py-2.5 first:border-t-0" data-change-group={g.id}>
      <p className="text-sm font-medium">
        {g.title} <span className="font-normal text-muted">· {g.total ? `${g.total}${g.total > g.items.length ? `, largest ${g.items.length} shown` : ""}` : "none"}{g.span ? ` · ${g.span}` : ""}</span>
      </p>
      {g.items.length > 0 ? (
        <ul className="mt-1 space-y-0.5">
          {g.items.map((i) => (
            <li key={i.key} className="text-sm">
              <span className={TONE[i.tone]} aria-hidden="true">{MARK[i.tone]} </span>
              <SiteLink to={target(i, g)} className="font-medium">{i.title}</SiteLink> <span className="text-muted">{i.text}</span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-0.5 text-sm text-muted">{g.empty}</p>
      )}
      <p className="mt-1 text-xs text-muted">
        {g.standing}{g.testId ? <> <TestLink id={g.testId}>The test</TestLink> ·</> : null} <SiteLink to={{ tab: g.tab }}>all of them</SiteLink>
      </p>
    </li>
  );
}

export function WhatChangedView({ changed }: { changed: WhatChanged }) {
  return (
    <section className="rounded-xl border border-border bg-surface" data-what-changed aria-label="What changed since the last session">
      <header className="px-4 pt-3">
        <p className="t-label text-muted">What changed · a change is not a call</p>
        <p className="mt-1 text-base font-medium">{changed.headline}</p>
        {changed.notes.map((n) => <p key={n} className="mt-0.5 text-xs text-warn">{n}</p>)}
      </header>
      <ul className="mt-2">{changed.groups.map((g) => <Group key={g.id} g={g} />)}</ul>
      <p className="border-t border-border px-4 py-2 text-xs text-muted">Differences between snapshots the site already keeps; nothing is fetched or scored for this list. <ReadAt at={changed.at} every="30 min" />; re-read after each collector run while this page is open. Not advice.</p>
    </section>
  );
}

export function WhatChangedToday() {
  const read = useServerFn(loadWhatChanged);
  // The snapshots change when the collector runs (twice an hour): re-read just after each run while shown (fresh1),
  // each read under the page's own deadline.
  const state = useVisiblePoll<{ changed: WhatChanged | null; unavailable: string | null }>("what-changed", () => readWithin(read(), "What changed").catch((e: unknown) => ({ changed: null, unavailable: failedWords(e, "the read did not come back") })), 30 * 60_000, { aligned: true }) ?? null;
  if (!state) return <p className="text-sm text-muted" role="status">Reading what changed since the last trading day…</p>;
  if (!state.changed) return <p className="text-sm text-muted">What changed could not be read{state.unavailable ? ` (${state.unavailable})` : ""}.</p>;
  return <WhatChangedView changed={state.changed} />;
}
