import { useEffect, useState } from "react";
import { View, ViewBar } from "@/components/ui/page-views";
import { sourceAnchor } from "@/lib/palette";
import { OptionsDataQuality } from "@/components/options-flow";
import { DataQualityBlock } from "@/components/data-quality";
import { useServerFn } from "@tanstack/react-start";
import { SOURCES_MISSING, SOURCES_USED, type SourceGap } from "@/lib/sources";
import { CONNECTIONS } from "@/lib/connections";
import { countsSentence } from "@/lib/source-watch";
import { loadSourceWatchView, type SourceWatch } from "@/lib/model.functions";
import { Fold } from "@/components/ui/fold";
import { ageWords, olderThan } from "@/lib/display-text";

/** The source watch is written once a day; a verdict older than this has missed a run. */
const WATCH_FRESH_HOURS = 30;
import { CoverageCard } from "@/components/coverage";
import { FeedsLiveBlock } from "@/components/feeds-live";
import { DataUseBlock } from "@/components/data-use";
import { OpenFigiLine } from "@/components/sources5-readings";
import { DataStatusBlock } from "@/components/data-status";
import { MarketstackSourcesView } from "@/components/marketstack-views";
import { MarketstackExplorer } from "@/components/ms-explorer";
import { LearnResearchView } from "@/components/learn-research";

/**
 * The source watch's last stored verdict, whole: whether anything needs a person, the counts, every alarm, everything
 * being watched without an alarm (trouble under a day, keys not set, readers that paused themselves, readers with
 * nothing stored yet) and any hold that was lifted. It reads the stored verdict only, by itself, so it shows whether
 * or not anything else on the page has loaded. Used on the Sources tab and in the Model tab's data section.
 */
export function SourceWatchBlock({ className = "" }: { className?: string }) {
  const fetchWatch = useServerFn(loadSourceWatchView);
  const [watch, setWatch] = useState<SourceWatch | null | undefined | "failed">(undefined);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let live = true;
    setWatch(undefined);
    fetchWatch()
      .then((w) => live && setWatch(w))
      .catch(() => live && setWatch("failed"));
    return () => {
      live = false;
    };
  }, [fetchWatch, attempt]);
  const box = `rounded-lg border border-border bg-surface px-3 py-2 text-sm ${className}`;
  if (watch === undefined) return <p className={`${box} text-muted`}>Reading the source watch…</p>;
  if (watch === "failed")
    return (
      <p className={`${box} text-muted`}>
        The source watch could not be read just now.{" "}
        <button type="button" onClick={() => setAttempt((n) => n + 1)} className="ml-1 inline-flex min-h-11 items-center rounded-md border border-border px-3 text-primary hover:bg-surface-2">
          Try again
        </button>
      </p>
    );
  if (!watch) return <p className={`${box} text-muted`}>Source watch: no verdict is stored yet. It is written the first time the watch runs, or the store could not be reached.</p>;
  const alarms = Array.isArray(watch.alarms) ? watch.alarms : [];
  const watching = Array.isArray(watch.watch) ? watch.watch : [];
  const lifted = Array.isArray(watch.lifted) ? watch.lifted : [];
  const c = watch.counts;
  // The verdict's sentences carry spans ("refused 5 hours ago") measured when it was written. Past a day and a bit the
  // daily job has missed a run, and those spans are no longer true: say how old the verdict is (dataaudit W10).
  const old = olderThan(watch.at, WATCH_FRESH_HOURS, Date.now());
  return (
    <div className={box}>
      {old && (
        <p className="mb-1 font-medium text-down">
          This verdict is {ageWords(watch.at, Date.now())} old: the daily check has not written a newer one. Every length of time below (&quot;for 5 hours&quot;, &quot;2 days ago&quot;) was measured when it was written, so add that age to it.
        </p>
      )}
      <p className="font-medium">
        {alarms.length ? `Source watch: ${alarms.length} need${alarms.length === 1 ? "s" : ""} a person` : old ? "Source watch: nothing had been down for a day or more when this was written" : "Source watch: nothing has been down for a day or more"}
        <span className="font-normal text-muted"> · checked {String(watch.at ?? "").slice(0, 16).replace("T", " ") || "–"} UTC. Every source is rechecked through the day, and a daily job emails the owner if any stays down for a day.</span>
      </p>
      <p className="mt-1 text-xs text-muted">
        Overall: {watch.ok ? "all clear (no alarm)" : "not clear (at least one alarm)"}.
        {c ? ` ${countsSentence(c)}` : ""}
      </p>
      {alarms.length > 0 && (
        <ul className="mt-1 list-disc space-y-1 pl-5 text-down">
          {alarms.map((a) => (
            <li key={a.id}>{a.text}</li>
          ))}
        </ul>
      )}
      {watching.length > 0 ? (
        <Fold summary="Being watched, no alarm" hint={`${watching.length}: trouble for less than a day, keys not set, readers that paused themselves, or nothing stored yet`} className="mt-2" inset>
          <ul className="list-disc space-y-1 pl-5">
            {watching.map((w) => (
              <li key={w.id}>{w.text}</li>
            ))}
          </ul>
        </Fold>
      ) : (
        <p className="mt-1 text-xs text-muted">Nothing else is being watched: no source is in trouble for less than a day, no key is missing, and no reader has paused itself.</p>
      )}
      {lifted.map((l) => (
        <p key={l} className="mt-1 text-xs text-muted">{l}</p>
      ))}
    </div>
  );
}

const STATUS: Record<SourceGap["status"], { label: string; style: string }> = {
  next: { label: "Can add", style: "border-up/50 text-up" },
  key: { label: "Needs a free key", style: "border-primary/50 text-primary" },
  hard: { label: "Free but unreliable", style: "border-border text-muted" },
};

export function SourcesPage() {
  // One count of sources in use: every host the site reads, from the same list the source watch checks.
  const used = CONNECTIONS.length;
  // A filter over both lists: words in the name, what it gives or what it feeds, and the status of the unused ones.
  const [find, setFind] = useState("");
  const [status, setStatus] = useState<SourceGap["status"] | "all">("all");
  const words = find.toLowerCase().split(/\s+/).filter(Boolean);
  const hit = (...parts: Array<string | null | undefined>) => {
    const hay = parts.filter(Boolean).join(" ").toLowerCase();
    return words.every((w) => hay.includes(w));
  };
  const groups = SOURCES_USED.map((group) => ({ ...group, sources: group.sources.filter((source) => hit(group.area, source.name, source.gives, source.feeds, source.limit)) })).filter((group) => group.sources.length);
  const missing = SOURCES_MISSING.filter((source) => (status === "all" || source.status === status) && hit(source.name, source.gives, source.adds, source.note));
  return (
    <div className="space-y-4">
      <section className="rounded-xl border border-border bg-surface px-5 py-5">
        <p className="text-xs uppercase tracking-wider text-muted">Sources</p>
        <h1 className="mt-1 text-2xl font-semibold">{used} sources in use, {SOURCES_MISSING.length} free {SOURCES_MISSING.length === 1 ? "one" : "ones"} not used yet</h1>
        <p className="mt-2 max-w-3xl text-sm text-muted">Where every figure on this site comes from, whether each source is answering now, and the free sources not read yet.</p>
        <Fold summary="How this page is laid out" hint="the count, the watch, the groups" className="mt-3" inset>
          <p className="text-sm text-muted">
            Everything on this site comes from free, public data. The count is every outside address the site reads, the same list the source watch below checks. After the watch, the sources are grouped by what they feed, with where each falls short; each group opens with a tap, and the filter opens every group with a match. Below that are the free sources the site does not read yet, with what each would let it test. More data does not by itself make a prediction better: a new source earns a place only when a rule built on it clears the same bar as everything else.
          </p>
        </Fold>
      </section>

      <ViewBar />
      <View k="watch" className="space-y-4">
      <CoverageCard />

      <div id="source-watch" className="scroll-mt-28">
        <SourceWatchBlock />
      </div>

      <FeedsLiveBlock />
      </View>

      <View k="status" className="space-y-4" lazy>
      <DataStatusBlock />
      </View>

      <View k="marketstack" className="space-y-4" lazy>
      <MarketstackSourcesView />
      </View>

      <View k="msx" className="space-y-4" lazy>
      <MarketstackExplorer />
      </View>

      <View k="research" className="space-y-4" lazy>
      <LearnResearchView />
      </View>

      <View k="use" className="space-y-4" lazy>
      <DataUseBlock />

      <OpenFigiLine />

      <DataQualityBlock />

      <OptionsDataQuality />
      </View>

      <View k="list" className="space-y-4" lazy>
      <div className="flex flex-wrap items-center gap-2">
        <input type="search" value={find} onChange={(e) => setFind(e.target.value)} placeholder="Filter sources, e.g. weather, Fed, key" aria-label="Filter sources" className="min-h-11 w-full rounded-lg border border-border bg-surface px-3 text-sm sm:w-80" />
        {(["all", "next", "key", "hard"] as const).map((id) => (
          <button key={id} type="button" onClick={() => setStatus(id)} aria-pressed={status === id} className={`min-h-9 rounded-full border px-3 text-xs ${status === id ? "border-primary text-primary" : "border-border text-muted"}`}>
            {id === "all" ? "Every unused source" : STATUS[id].label}
          </button>
        ))}
        {words.length > 0 && <span className="text-xs text-muted">{groups.reduce((n, g) => n + g.sources.length, 0)} in use and {missing.length} unused match.</span>}
      </div>

      {groups.map((group) => (
        <Fold key={`${group.area}-${words.length > 0}`} open={words.length > 0 ? true : undefined} summary={group.area} hint={`${group.sources.length} source${group.sources.length === 1 ? "" : "s"}${group.sources.some((x) => x.limit) ? `, ${group.sources.filter((x) => x.limit).length} with a limit` : ""}`} className="rounded-xl border border-border bg-surface">
          <ul className="-mx-4 -my-3 divide-y divide-border">
            {group.sources.map((source) => (
              <li key={source.name} id={sourceAnchor(source.name)} className="min-w-0 scroll-mt-28 break-words px-4 py-3 text-sm">
                <p className="font-medium">{source.name}</p>
                <p className="mt-0.5 text-muted">{source.gives}.</p>
                <p className="mt-0.5 text-xs text-muted">Feeds: {source.feeds}.</p>
                {source.limit && <p className="mt-0.5 text-xs text-down">Limit: {source.limit}</p>}
              </li>
            ))}
          </ul>
        </Fold>
      ))}
      </View>

      <View k="missing" className="space-y-4" lazy>
      <section className="rounded-xl border border-primary/40 bg-surface">
        <div className="border-b border-border px-4 py-3">
          <h2 className="text-sm font-medium">Free sources not used yet</h2>
          <p className="text-xs text-muted">In rough order of how much each is likely to add.</p>
        </div>
        <ul className="divide-y divide-border">
          {!missing.length && <li className="px-4 py-3 text-sm text-muted">No unused source matches that filter.</li>}
          {missing.map((source) => (
            <li key={source.name} className="flex gap-3 px-4 py-3 text-sm">
              <span className={`mt-0.5 h-fit shrink-0 rounded-full border px-2 py-0.5 text-[10px] uppercase tracking-wider ${STATUS[source.status].style}`}>{STATUS[source.status].label}</span>
              <span className="min-w-0 break-words">
                <span className="font-medium">{source.name}.</span> <span className="text-muted">{source.gives}.</span>
                <span className="mt-0.5 block text-xs">Would add: {source.adds}</span>
                {source.note && <span className="mt-0.5 block text-xs text-muted">{source.note}</span>}
              </span>
            </li>
          ))}
        </ul>
        <p className="border-t border-border px-4 py-3 text-xs text-muted">
          Not free, so not on this list: complete single-stock price history that includes failed companies, real-time options and order-flow feeds, analyst estimate histories, and earnings-call transcripts. The first of those is the one that would matter most here.
        </p>
      </section>
      </View>
    </div>
  );
}
