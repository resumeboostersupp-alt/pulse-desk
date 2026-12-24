import { useEffect, useMemo, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { loadNewsBoard, type NewsBoard as Board, type NewsItem } from "@/lib/news-board.functions";
import { ReadAt } from "@/components/ui/read-at";
import { FederalRegisterToday } from "@/components/federal-register";

const TOPIC_LABELS: Array<[NewsItem["topic"], string]> = [
  ["markets", "Markets"],
  ["economy", "Economy"],
  ["politics", "Politics"],
  ["technology", "Technology"],
  ["company", "Company news"],
  ["other", "Other"],
];
const SHOWN = 15;
const NOT_A_SIGNAL = "Headlines are here for reading only. They are never scored, counted or used as a signal for any pick, chance or ranking on this site.";

const when = (iso: string | null) => {
  const t = iso ? Date.parse(iso) : NaN;
  return Number.isFinite(t) ? new Date(t).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZone: "America/New_York" }) : "–";
};

/** Headlines from every news reader the site has, grouped by topic, newest first. Reading only; never a signal. */
export function NewsBoard() {
  const fetchBoard = useServerFn(loadNewsBoard);
  const [board, setBoard] = useState<Board | null | undefined>(undefined);
  const [find, setFind] = useState("");
  const [topic, setTopic] = useState<NewsItem["topic"] | "all">("all");
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const [via, setVia] = useState<string>("all");
  useEffect(() => {
    let alive = true;
    // A failed re-read keeps what is on screen.
    const read = () =>
      fetchBoard()
        .then((v) => alive && setBoard((old) => v ?? old ?? null))
        .catch(() => alive && setBoard((old) => old ?? null));
    read();
    const t = setInterval(read, 10 * 60_000);
    return () => {
      alive = false;
      clearInterval(t);
    };
  }, [fetchBoard]);
  const groups = useMemo(() => {
    const words = find.toLowerCase().split(/\s+/).filter(Boolean);
    const items = (board?.items ?? []).filter((i) => {
      if (topic !== "all" && i.topic !== topic) return false;
      if (via !== "all" && i.via !== via) return false;
      if (!words.length) return true;
      const hay = `${i.title} ${i.outlet} ${i.via} ${i.symbols.join(" ")}`.toLowerCase();
      return words.every((w) => hay.includes(w));
    });
    return TOPIC_LABELS.map(([id, label]) => ({ id, label, items: items.filter((i) => i.topic === id) })).filter((g) => g.items.length > 0);
  }, [board, find, topic, via]);
  // The readers that gave headlines, with counts, for the filter by source.
  const readers = useMemo(() => {
    const c = new Map<string, number>();
    for (const i of board?.items ?? []) c.set(i.via, (c.get(i.via) ?? 0) + 1);
    return [...c.entries()].sort((a, b) => b[1] - a[1]);
  }, [board]);
  const counts = useMemo(() => {
    const c: Record<string, number> = {};
    for (const i of board?.items ?? []) c[i.topic] = (c[i.topic] ?? 0) + 1;
    return c;
  }, [board]);
  const chip = (on: boolean) => `min-h-9 rounded-full border px-2.5 py-0.5 text-xs ${on ? "border-primary text-primary" : "border-border text-muted hover:text-fg"}`;
  return (
    <section className="rounded-xl border border-border bg-surface p-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-lg font-semibold">News from every reader the site has</h2>
        {board !== null && <ReadAt at={board?.at} every="10 min" from="headline" hold />}
      </div>
      <p className="mt-1 text-sm text-muted">{NOT_A_SIGNAL}</p>
      <FederalRegisterToday />
      {board === undefined && <p className="mt-2 min-h-[100dvh] text-sm text-muted">Reading the news feeds…</p>}
      {board === null && <p className="mt-2 text-sm text-muted">The news could not be read just now.</p>}
      {board && (
        <>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <input value={find} onChange={(e) => setFind(e.target.value)} placeholder="Filter headlines, e.g. oil" aria-label="Filter headlines" className="w-52 rounded-md border border-border bg-bg px-2 py-1 text-sm" />
            <button type="button" className={chip(topic === "all")} onClick={() => setTopic("all")}>All ({board.items.length})</button>
            {TOPIC_LABELS.filter(([id]) => counts[id]).map(([id, label]) => (
              <button key={id} type="button" className={chip(topic === id)} onClick={() => setTopic(id)}>
                {label} ({counts[id]})
              </button>
            ))}
            {readers.length > 1 && (
              <select aria-label="Source" value={via} onChange={(e) => setVia(e.target.value)} className="min-h-9 rounded-md border border-border bg-bg px-2 text-xs">
                <option value="all">Every source</option>
                {readers.map(([name, n]) => (
                  <option key={name} value={name}>{name} ({n})</option>
                ))}
              </select>
            )}
          </div>
          {board.items.length === 0 && <p className="mt-3 text-sm text-muted">No reader gave headlines just now.</p>}
          {board.items.length > 0 && groups.length === 0 && <p className="mt-3 text-sm text-muted">No headline matches that filter.</p>}
          {groups.map((g) => {
            const all = open[g.id] || find.trim() !== "";
            const shown = all ? g.items : g.items.slice(0, SHOWN);
            return (
              <div key={g.id} className="mt-4">
                <h3 className="text-sm font-medium">
                  {g.label} <span className="font-normal text-muted">({g.items.length})</span>
                </h3>
                {g.id === "company" && <p className="text-xs text-muted">Headlines that name a company on one of the site's lists (Picks, the model portfolio, the latest spike scan).</p>}
                <ul className="mt-1 divide-y divide-border">
                  {shown.map((i) => (
                    <li key={i.url} className="py-2">
                      <a href={i.url} target="_blank" rel="noreferrer" className="text-sm hover:underline max-sm:block max-sm:min-h-11 max-sm:py-0.5">
                        {i.title}
                      </a>
                      <p className="mt-0.5 font-mono text-xs text-muted">
                        {i.outlet}
                        {i.via !== i.outlet ? ` via ${i.via}` : ""} · {when(i.date)}
                        {i.symbols.length ? ` · ${i.symbols.join(", ")}` : ""}
                      </p>
                    </li>
                  ))}
                </ul>
                {g.items.length > shown.length && (
                  <button type="button" className="mt-1 text-xs text-primary hover:underline" onClick={() => setOpen((o) => ({ ...o, [g.id]: true }))}>
                    Show all {g.items.length}
                  </button>
                )}
              </div>
            );
          })}
          <div className="mt-5 border-t border-border pt-3">
            <h3 className="text-xs font-medium uppercase tracking-wider text-muted">Sources</h3>
            <ul className="mt-1 space-y-0.5 text-xs">
              {board.sources.map((s) => (
                <li key={s.id} className={s.status === "failed" ? "text-down" : s.status === "read" ? "" : "text-muted"}>
                  <span className="font-medium">{s.name}</span> ({s.host}): {s.note}
                  {s.status !== "no-key" && (
                    <>
                      {"; "}
                      <ReadAt at={s.at} every="10 min" />
                    </>
                  )}
                </li>
              ))}
            </ul>
            <p className="mt-2 text-xs text-muted">Times are New York time. The same story from several outlets is shown once, newest first; a missing time shows as "–".</p>
          </div>
        </>
      )}
    </section>
  );
}
