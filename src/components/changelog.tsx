import { useEffect, useMemo, useState } from "react";
import { WANT_EVENT } from "@/lib/go-event";
import { changeAnchor } from "@/lib/palette";
import { CHANGELOG, type ChangeKind } from "@/lib/changelog";
import { changelogDays } from "@/lib/proof-tabs";
import { NAV_ITEMS, type Tab } from "@/lib/nav";
import { pagesNamed } from "@/lib/tabs2-a";
import { SiteLink } from "@/components/ui/site-link";

/** Every page by its menu label, for the links under an update (tabs2 A). */
const PAGES = NAV_ITEMS.map((i) => ({ tab: i.id, label: i.label }));

const KIND: Record<ChangeKind, { label: string; style: string }> = {
  model: { label: "Model", style: "border-primary/50 text-primary" },
  feature: { label: "New", style: "border-up/50 text-up" },
  fix: { label: "Fix", style: "border-down/50 text-down" },
  data: { label: "Data", style: "border-border text-muted" },
};

/** How many updates show before "Show older" (tabs upgrade 2026-12-07: the page had grown past 250,000 characters). */
const SHOWN = 12;
const MORE = 20;

export function ChangelogPage() {
  const [only, setOnly] = useState<ChangeKind | "all">("all");
  const [find, setFind] = useState("");
  const [limit, setLimit] = useState(SHOWN);
  const [openAll, setOpenAll] = useState(false);
  // Round 4: a link to an older entry (from the search) shows enough of the list to include it.
  useEffect(() => {
    const want = (event: Event) => {
      const id = (event as CustomEvent<string>).detail;
      if (typeof id !== "string" || !id.startsWith("log-")) return;
      const at = CHANGELOG.findIndex((r) => changeAnchor(r.date, r.title) === id);
      if (at >= 0) {
        setFind("");
        setOnly("all");
        setLimit((l) => Math.max(l, at + 1));
      }
    };
    window.addEventListener(WANT_EVENT, want);
    return () => window.removeEventListener(WANT_EVENT, want);
  }, []);
  const kinds = Object.keys(KIND) as ChangeKind[];
  const all = useMemo(() => changelogDays(CHANGELOG, find, only), [find, only]);
  const changes = all.reduce((n, d) => n + d.changes, 0);
  const updates = all.reduce((n, d) => n + d.releases.length, 0);
  // The newest `limit` updates, still grouped by their day.
  const shown: typeof all = [];
  let left = limit;
  for (const d of all) {
    if (left <= 0) break;
    shown.push({ ...d, releases: d.releases.slice(0, left) });
    left -= d.releases.length;
  }
  const searching = find.trim() !== "" || only !== "all";
  const newestRelease = shown[0]?.releases[0] ?? null;
  const newest = CHANGELOG.map((r) => r.date).sort().at(-1) ?? "–";
  const newestCount = CHANGELOG.filter((r) => r.date === newest).reduce((n, r) => n + r.changes.length, 0);
  const pill = (on: boolean) => `min-h-9 rounded-full border px-3 py-1 text-xs ${on ? "border-primary text-primary" : "border-border text-muted hover:bg-surface-2"}`;
  return (
    <div className="space-y-4">
      <section className="rounded-xl border border-border bg-surface px-5 py-5">
        <p className="text-xs uppercase tracking-wider text-muted">Changelog</p>
        <h1 className="mt-1 text-2xl font-semibold">What changed, newest first</h1>
        <p className="mt-2 max-w-3xl text-sm text-muted">
          Latest: {newestCount} change{newestCount === 1 ? "" : "s"} on {newest}. Every update a visitor could notice is written here: a changed model, a new page, a fixed bug, a new source of data. A model change says what was measured before and after.
        </p>
        <div className="mt-3 flex flex-wrap items-center gap-1.5">
          <input
            type="search"
            value={find}
            onChange={(e) => {
              setFind(e.target.value);
              setLimit(SHOWN);
            }}
            placeholder="Find a change, e.g. Holdings, OECD"
            aria-label="Find a change by its words"
            className="min-h-9 w-full rounded-full border border-border bg-bg px-3 text-xs sm:mr-2 sm:w-64"
          />
          <button type="button" onClick={() => setOnly("all")} aria-pressed={only === "all"} className={pill(only === "all")}>All</button>
          {kinds.map((kind) => (
            <button key={kind} type="button" onClick={() => setOnly(kind)} aria-pressed={only === kind} className={pill(only === kind)}>
              {KIND[kind].label}
            </button>
          ))}
        </div>
        <p className="mt-2">
          <button type="button" onClick={() => setOpenAll((on) => !on)} aria-pressed={openAll} className={pill(openAll)}>{openAll ? "One line per update" : "Open every update"}</button>
        </p>
        <p className="mt-2 text-xs text-muted">
          {changes.toLocaleString("en-US")} change{changes === 1 ? "" : "s"} in {updates.toLocaleString("en-US")} update{updates === 1 ? "" : "s"} over {all.length} day{all.length === 1 ? "" : "s"}{find.trim() || only !== "all" ? " match" : ""}; showing the newest {Math.min(limit, updates)}.
        </p>
      </section>
      {!all.length && (
        <p className="text-sm text-muted">
          No change matches.{" "}
          <button type="button" className="text-primary hover:underline" onClick={() => { setFind(""); setOnly("all"); }}>Clear</button>
        </p>
      )}
      {shown.map((day) => (
        <div key={day.date} className="space-y-2">
          <h2 className="px-1 font-mono text-xs text-muted">{day.date} · {all.find((d) => d.date === day.date)?.releases.length ?? day.releases.length} update{(all.find((d) => d.date === day.date)?.releases.length ?? 0) === 1 ? "" : "s"}, {day.changes} change{day.changes === 1 ? "" : "s"}</h2>
          {day.releases.map((release) => (
            // nav2: one line per update (its title and how many changes); pressing it opens its changes in place. The newest
            // update, a search and "Open every update" open them; a link to an update (#log-…) opens that one.
            <details key={`${release.date}-${release.title}`} id={changeAnchor(release.date, release.title)} open={openAll || searching || release === newestRelease} className="scroll-mt-28 rounded-xl border border-border bg-surface">
              <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 px-4 py-2 [&::-webkit-details-marker]:hidden">
                <span className="fold-chev text-muted" aria-hidden="true">›</span>
                <h3 className="min-w-0 flex-1 text-sm font-medium">{release.title}</h3>
                <span className="shrink-0 whitespace-nowrap text-xs text-muted">{release.changes.length} change{release.changes.length === 1 ? "" : "s"}</span>
              </summary>
              {/* tabs2 A: the pages this update names by their menu label, as links (at most three). */}
              {(() => {
                const named = pagesNamed(`${release.title} ${release.changes.map((c) => c.text).join(" ")}`, PAGES);
                return named.length ? (
                  <p className="border-t border-border px-4 py-2 text-xs text-muted">
                    Open:{" "}
                    {named.map((p, i) => (
                      <span key={p.tab}>
                        {i ? " · " : ""}
                        <SiteLink to={{ tab: p.tab as Tab }} className="inline-block py-1">{p.label}</SiteLink>
                      </span>
                    ))}
                  </p>
                ) : null;
              })()}
              <ul className="divide-y divide-border border-t border-border">
                {release.changes.map((change) => (
                  <li key={change.text} className="flex gap-3 px-4 py-3 text-sm">
                    <span className={`mt-0.5 h-fit shrink-0 rounded-full border px-2 py-0.5 text-[11px] uppercase tracking-wider ${KIND[change.kind as ChangeKind]?.style ?? ""}`}>{KIND[change.kind as ChangeKind]?.label ?? change.kind}</span>
                    <span className="min-w-0 break-words">{change.text}</span>
                  </li>
                ))}
              </ul>
            </details>
          ))}
        </div>
      ))}
      {updates > limit && (
        <button type="button" onClick={() => setLimit((n) => n + MORE)} className="min-h-11 w-full rounded-xl border border-border bg-surface px-4 text-sm text-muted hover:text-fg">
          Show {Math.min(MORE, updates - limit)} older updates ({updates - limit} more)
        </button>
      )}
    </div>
  );
}
