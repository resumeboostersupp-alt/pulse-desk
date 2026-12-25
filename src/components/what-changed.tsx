// "What changed" on Today (insights round, stage C): the largest changes in the site's own readings between its two
// newest stored sessions, by kind, each linked to its evidence. Rules in src/lib/what-changed.ts; one stored read.
// tabs28: from the second visit on it compares with the last time Today was open in this browser instead (last-look.ts).
import { readWithin } from "@/components/client-watch";
import { failedWords } from "@/lib/deadline";
import { useServerFn } from "@tanstack/react-start";
import { useEffect, useMemo, useState } from "react";
import { loadChangedSince, loadWhatChanged, type WhatChanged } from "@/lib/what-changed.functions";
import { LOOK_KEY, nextLook, readLook } from "@/lib/last-look";
import { readWatch } from "@/components/watch-star";
import type { ChangeGroup, ChangeItem } from "@/lib/what-changed";
import { marketLink, testLink, type GoDetail } from "@/lib/go-event";
import { SiteLink, TestLink } from "@/components/ui/site-link";
import { ReadAt } from "@/components/ui/read-at";
import { PhoneList } from "@/components/ui/phone-list";
import { useVisiblePoll } from "@/lib/use-visible-poll";

const TONE = { up: "text-up", down: "text-down", muted: "text-muted" } as const;
const MARK = { up: "▲", down: "▼", muted: "·" } as const;
const kindOf = (s: string) => (s.endsWith("=F") ? "futures" : s.endsWith("-USD") ? "crypto" : "equity");
const target = (i: ChangeItem, g: ChangeGroup): GoDetail => (i.link.symbol ? marketLink(i.link.symbol, null, kindOf(i.link.symbol)) : i.link.test ? testLink(i.link.test) : { tab: i.link.tab ?? g.tab });

function Group({ g }: { g: ChangeGroup }) {
  return (
    <li className="border-t border-border px-4 py-2.5 first:border-t-0" data-change-group={g.id}>
      <p className="text-sm font-medium">
        {g.title} <span className="font-normal text-muted">· {g.total ? `${g.total}${g.total > g.items.length ? `, largest ${g.items.length} shown` : ""}` : "none"}{g.span ? ` · ${g.span}` : ""}</span>
      </p>
      {g.items.length > 0 ? (
        // tabs40: a phone starts each kind with its three largest changes ("Show all 6 …" under them): the list was
        // 2,660 px of today/all@phone's 12,208 px (live check 51565764111). A computer shows every one as before.
        <PhoneList first={3} total={g.items.length} noun="changes of this kind" className="mt-1 space-y-0.5">
          {g.items.map((i) => (
            <li key={i.key} className="text-sm">
              <span className={TONE[i.tone]} aria-hidden="true">{MARK[i.tone]} </span>
              <SiteLink to={target(i, g)} className="cell-tap font-medium">{i.title}</SiteLink> <span className="text-muted">{i.text}</span>
            </li>
          ))}
        </PhoneList>
      ) : (
        <p className="mt-0.5 text-sm text-muted">{g.empty}</p>
      )}
      <p className="mt-1 text-xs text-muted">
        {g.standing}{g.testId ? <> <TestLink id={g.testId}>The test</TestLink>{g.id === "starred" ? "" : " ·"}</> : null}{g.id === "starred" ? null : <> <SiteLink to={{ tab: g.tab }}>all of them</SiteLink></>}
      </p>
    </li>
  );
}

const lookText = (ms: number) => new Date(ms).toLocaleString("en-US", { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

/** `lead`: the line above the list (when this browser last looked); `swap`: the button to the other comparison. */
export function WhatChangedView({ changed, lead, swap }: { changed: WhatChanged; lead?: string; swap?: { label: string; onClick: () => void } }) {
  return (
    <section className="rounded-xl border border-border bg-surface" data-what-changed={changed.since ? "look" : "session"} aria-label={changed.since ? "What changed since your last look" : "What changed since the last session"}>
      <header className="px-4 pt-3">
        <p className="t-label text-muted">What changed · a change is not a call</p>
        {lead || swap ? (
          <p className="mt-0.5 text-sm text-muted">
            {lead}{" "}
            {swap ? <button type="button" onClick={swap.onClick} className="min-h-11 text-primary underline underline-offset-2 sm:min-h-0">{swap.label}</button> : null}
          </p>
        ) : null}
        <p className="mt-1 text-base font-medium">{changed.headline}</p>
        {changed.notes.map((n) => <p key={n} className="mt-0.5 text-xs text-warn">{n}</p>)}
      </header>
      {/* uiux9 item 5 (Today on a phone, 11,000+ px; this list was the page's tallest block at 2,496 px): a phone starts with
          the first three kinds of change and "Show all N kinds of change"; a computer shows every kind as before. */}
      <PhoneList first={3} total={changed.groups.length} noun="kinds of change" className="mt-2">{changed.groups.map((g) => <Group key={g.id} g={g} />)}</PhoneList>
      {changed.quiet ? <p className="px-4 pb-2 text-xs text-muted">{changed.quiet}</p> : null}
      <p className="border-t border-border px-4 py-2 text-xs text-muted">Differences between snapshots the site already keeps; nothing is fetched or scored for this list. <ReadAt at={changed.at} every="30 min" />; re-read after each collector run while this page is open. Not advice.</p>
    </section>
  );
}

/**
 * When Today was last open in this browser before this look: undefined until storage is read, null on a first visit or
 * with storage off. While Today stays on screen its time is written each minute.
 */
function useLastLook(): number | null | undefined {
  const [prev, setPrev] = useState<number | null | undefined>(undefined);
  useEffect(() => {
    const mark = () => {
      if (document.visibilityState !== "visible") return;
      try {
        const look = nextLook(readLook(window.localStorage.getItem(LOOK_KEY)), Date.now());
        window.localStorage.setItem(LOOK_KEY, JSON.stringify(look));
        setPrev(look.prev);
      } catch {
        setPrev(null);
      }
    };
    mark();
    const id = window.setInterval(mark, 60_000);
    document.addEventListener("visibilitychange", mark);
    return () => {
      window.clearInterval(id);
      document.removeEventListener("visibilitychange", mark);
    };
  }, []);
  return prev;
}

type Answer = { changed: WhatChanged | null; unavailable: string | null };
const EVERY_MS = 30 * 60_000;

export function WhatChangedToday() {
  const read = useServerFn(loadWhatChanged);
  const readSince = useServerFn(loadChangedSince);
  const look = useLastLook();
  const [session, setSession] = useState(false);
  // Read once per look, so a star pressed on this page does not ask again.
  const symbols = useMemo(() => (look ? readWatch().map((w) => (w.kind === "equity" ? w.symbol : w.id)) : []), [look]);
  const failed = (e: unknown): Answer => ({ changed: null, unavailable: failedWords(e, "the read did not come back") });
  // The snapshots change when the collector runs (twice an hour): re-read just after each run while shown (fresh1),
  // each read under the page's own deadline.
  const since = useVisiblePoll<Answer>(look ? `changed-since:${look}` : null, () => readWithin(readSince({ data: { since: look ?? 0, symbols } }), "What changed").catch(failed), EVERY_MS, { aligned: true });
  const nothingNew = !!since?.changed && !since.changed.groups.length;
  const wantSession = look === null || (!!look && (session || nothingNew || (since !== undefined && !since?.changed)));
  const state = useVisiblePoll<Answer>(wantSession ? "what-changed" : null, () => readWithin(read(), "What changed").catch(failed), EVERY_MS, { aligned: true }) ?? null;
  if (look && !session && since?.changed && !nothingNew) {
    return <WhatChangedView changed={since.changed} lead={`Since your last look, ${lookText(look)}. That time is kept in this browser only.`} swap={{ label: "Show the last session instead", onClick: () => setSession(true) }} />;
  }
  if (!wantSession || !state) return <p className="text-sm text-muted" role="status">Reading what changed since {look ? "your last look" : "the last trading day"}…</p>;
  if (!state.changed) return <p className="text-sm text-muted">What changed could not be read{state.unavailable ? ` (${state.unavailable})` : ""}.</p>;
  const lead =
    look == null ? "From your next visit this compares with your last look. The time of a look is kept in this browser only."
    : nothingNew ? `Nothing newer has been stored since your last look, ${lookText(look)}. This is the last session.`
    : session ? "The last session."
    : `What changed since your last look could not be read${since?.unavailable ? ` (${since.unavailable})` : ""}. This is the last session.`;
  return <WhatChangedView changed={state.changed} lead={lead} swap={session && !nothingNew && since?.changed ? { label: "Show what changed since your last look", onClick: () => setSession(false) } : undefined} />;
}
