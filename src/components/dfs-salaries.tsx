import { useEffect, useMemo, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { Fold } from "@/components/ui/fold";
import { ReadAt } from "@/components/ui/read-at";
import { loadDfsSalaries, type DfsPlayerView, type DfsSlateView, type DfsView } from "@/lib/dfs.functions";
import { DFS_MIN_SLATES, DFF_PUBLIC_ROWS, GRADED_SPORTS, SITE_NAME, SPORT_NAME, formGap, perThousand, positionsOf, type DfsSite, type DfsSport } from "@/lib/dfs";

const money = (x: number | null) => (x == null ? "–" : `$${x.toLocaleString("en-US")}`);
const pts = (x: number | null, d = 1) => (x == null || !Number.isFinite(x) ? "–" : x.toFixed(d));
const dayText = (iso: string) => new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-US", { weekday: "long", month: "short", day: "numeric", timeZone: "UTC" });
const timeText = (iso: string) => new Date(iso).toLocaleString("en-US", { weekday: "short", hour: "numeric", minute: "2-digit" });

type SortKey = "proj" | "salary" | "value" | "form";

/** How far to trust DFF's projection, in plain words, from the forward test's own standing. */
function trustLine(view: DfsView, sport: DfsSport): string {
  if (!GRADED_SPORTS.includes(sport)) return `Untested: this site has no free ${SPORT_NAME[sport]} box-score source it may read, so DFF's ${SPORT_NAME[sport]} projections are stored but cannot be checked here.`;
  const v = view.verdicts.find((x) => x.sport === sport);
  if (!v || v.state === "running") return `Untested so far: the site checks DFF's projection against the salary alone after each DraftKings slate, and decides nothing until ${DFS_MIN_SLATES} slates are graded (${v?.counted ?? 0} graded so far). Until then treat it as DFF's opinion, not a tested number.`;
  if (v.state === "passed") return `Tested: over its first ${DFS_MIN_SLATES} graded ${SPORT_NAME[sport]} slates DFF's projection ranked actual DraftKings points better than the salary alone and missed by less. ${v.said}`;
  if (v.state === "too few to tell") return `Not settled: ${v.said} Treat DFF's projection as its opinion, not a tested number.`;
  return `Tested and did not pass: over its first ${DFS_MIN_SLATES} graded ${SPORT_NAME[sport]} slates DFF's projection did not beat the salary alone on both measures. ${v.said}`;
}

function PlayerCard({ p }: { p: DfsPlayerView }) {
  const per = perThousand(p.proj, p.salary);
  return (
    <li className="border-t border-border py-2">
      <div className="flex items-baseline justify-between gap-2">
        <span className="min-w-0 truncate font-medium">{p.name}</span>
        <span className="shrink-0 font-semibold tabular-nums">{money(p.salary)}</span>
      </div>
      <div className="mt-0.5 flex flex-wrap gap-x-3 text-xs text-muted">
        <span>{p.pos} · {p.team} {p.loc === "@" ? "at" : "vs"} {p.opp}</span>
        <span>DFF {pts(p.proj)} pts</span>
        <span>{pts(per, 2)} per $1,000</span>
        {p.inj && <span className="text-down">{p.inj}</span>}
        {(p.l5 != null || p.szn != null) && <span>avg last 5 {pts(p.l5)} · season {pts(p.szn)}</span>}
      </div>
    </li>
  );
}

function SlateCard({ slate, view }: { slate: DfsSlateView; view: DfsView }) {
  const [pos, setPos] = useState<string>("ALL");
  const [sort, setSort] = useState<SortKey>("proj");
  const positions = useMemo(() => positionsOf(slate.sport, slate.players), [slate]);
  const shown = useMemo(() => {
    const list = slate.players.filter((p) => pos === "ALL" || p.pos === pos);
    const key = (p: DfsPlayerView) => (sort === "salary" ? p.salary : sort === "value" ? perThousand(p.proj, p.salary) : sort === "form" ? formGap(p.l5, p.szn) : p.proj) ?? -Infinity;
    return [...list].sort((a, b) => key(b) - key(a));
  }, [slate, pos, sort]);
  const has = {
    inj: slate.players.some((p) => p.inj),
    l5: slate.players.some((p) => p.l5 != null),
    l10: slate.players.some((p) => p.l10 != null),
    szn: slate.players.some((p) => p.szn != null),
  };
  const g = view.graded[slate.sport];
  const started = slate.lockAt != null && Date.parse(slate.lockAt) <= view.now;
  const games = slate.games.length;
  return (
    <div className="mt-3">
      <p className="text-base font-semibold">
        {SITE_NAME[slate.site]} {SPORT_NAME[slate.sport]} slate, {dayText(slate.slateDate)}: {games} {games === 1 ? "game" : "games"} ({slate.games.join(", ")})
      </p>
      <p className="mt-0.5 text-sm text-muted">
        {slate.lockAt ? (started ? `Locked at ${timeText(slate.lockAt)} (first game started).` : `Locks at ${timeText(slate.lockAt)} (first game's start, your time).`) : "Lock time: – (the source page does not show it and the site holds no schedule for these games)."}{" "}
        {slate.players.length} players shown: the source shows only its top {DFF_PUBLIC_ROWS} by its own projection without an account, so this is not the whole pool.
      </p>
      <p className="mt-1 text-sm">
        <span className="font-medium">How far to trust the projection: </span>
        {slate.site === "fanduel" ? "FanDuel slates are stored but only DraftKings slates are checked. " : ""}
        {trustLine(view, slate.sport)}
      </p>
      {g && (g.graded > 0 || g.noPreLock > 0 || g.dropped > 0) && (
        <p className="mt-0.5 text-xs text-muted">
          Graded DraftKings slates: {g.graded}; waiting for final box scores: {g.waiting}; no read before the lock: {g.noPreLock}; dropped: {g.dropped}.
        </p>
      )}
      <p className="mt-1 text-xs text-muted">
        Salaries and projections: {view.source}, <ReadAt at={slate.readAt} every="2 hours" from="dfs-salary" />
        {slate.dffUpdatedAt ? ` · DFF last updated ${timeText(slate.dffUpdatedAt)}` : ""}. Salaries are DraftKings' / FanDuel's as DFF lists them; check the contest itself before entering.
      </p>
      <div className="mt-2 flex flex-wrap items-center gap-2 text-xs">
        <span className="text-muted">Position</span>
        {["ALL", ...positions].map((p) => (
          <button key={p} type="button" onClick={() => setPos(p)} className={`min-h-8 rounded-full border px-2.5 ${pos === p ? "border-primary text-primary" : "border-border text-muted"}`}>
            {p === "ALL" ? "All" : p}
          </button>
        ))}
        <label className="ml-auto text-muted">
          Sort{" "}
          <select value={sort} onChange={(e) => setSort(e.target.value as SortKey)} className="ml-1 min-h-8 rounded-lg border border-border bg-bg px-2 text-sm text-fg">
            <option value="proj">DFF projection</option>
            <option value="salary">Salary</option>
            <option value="value">Points per $1,000</option>
            {has.l5 && has.szn && <option value="form">Last 5 over season (hottest first)</option>}
          </select>
        </label>
      </div>
      <ul className="mt-2 md:hidden">
        {shown.map((p) => (
          <PlayerCard key={p.id} p={p} />
        ))}
      </ul>
      <div className="mt-2 hidden overflow-x-auto md:block">
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left text-xs text-muted">
              <th className="py-1 pr-3 font-medium">Player</th>
              <th className="py-1 pr-3 font-medium">Pos</th>
              <th className="py-1 pr-3 font-medium">Game</th>
              <th className="py-1 pr-3 text-right font-medium">Salary</th>
              <th className="py-1 pr-3 text-right font-medium" title="Daily Fantasy Fuel's projection, not this site's">DFF projection (theirs)</th>
              <th className="py-1 pr-3 text-right font-medium">Points per $1,000</th>
              {has.inj && <th className="py-1 pr-3 font-medium">Injury</th>}
              {has.l5 && <th className="py-1 pr-3 text-right font-medium">Avg last 5</th>}
              {has.l10 && <th className="py-1 pr-3 text-right font-medium">Avg last 10</th>}
              {has.szn && <th className="py-1 pr-3 text-right font-medium">Season avg</th>}
              {has.l5 && has.szn && <th className="py-1 pr-3 text-right font-medium" title="Average fantasy points over the last 5 games minus the season average, from DFF's figures: a recent-form comparison, not a forecast">Last 5 vs season</th>}
            </tr>
          </thead>
          <tbody>
            {shown.map((p) => (
              <tr key={p.id} className="border-t border-border">
                <td className="py-1.5 pr-3 font-medium">{p.name}</td>
                <td className="py-1.5 pr-3">{p.pos}</td>
                <td className="py-1.5 pr-3 text-muted">{p.team} {p.loc === "@" ? "at" : "vs"} {p.opp}</td>
                <td className="py-1.5 pr-3 text-right tabular-nums">{money(p.salary)}</td>
                <td className="py-1.5 pr-3 text-right tabular-nums">{pts(p.proj)}</td>
                <td className="py-1.5 pr-3 text-right tabular-nums">{pts(perThousand(p.proj, p.salary), 2)}</td>
                {has.inj && <td className={`py-1.5 pr-3 ${p.inj ? "text-down" : "text-xs text-muted"}`}>{p.inj || "none listed"}</td>}
                {has.l5 && <td className="py-1.5 pr-3 text-right tabular-nums">{pts(p.l5)}</td>}
                {has.l10 && <td className="py-1.5 pr-3 text-right tabular-nums">{pts(p.l10)}</td>}
                {has.szn && <td className="py-1.5 pr-3 text-right tabular-nums" title={p.szn == null ? "No season average in DFF's figures for this player (few or no games this season)" : undefined}>{pts(p.szn)}</td>}
                {has.l5 && has.szn && (() => {
                  const f = formGap(p.l5, p.szn);
                  return <td className={`py-1.5 pr-3 text-right tabular-nums ${f == null || f === 0 ? "" : f > 0 ? "text-up" : "text-down"}`}>{f == null ? "–" : `${f > 0 ? "+" : f < 0 ? "−" : ""}${Math.abs(f).toFixed(1)}`}</td>;
                })()}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function SportBlock({ sport, view }: { sport: DfsSport; view: DfsView }) {
  const sites = view.slates.filter((s) => s.sport === sport);
  const [site, setSite] = useState<DfsSite>(sites.some((s) => s.site === "draftkings") ? "draftkings" : (sites[0]?.site ?? "draftkings"));
  const slate = sites.find((s) => s.site === site) ?? sites[0];
  return (
    <div className="border-t border-border pt-3 first:border-t-0 first:pt-0">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="text-sm font-semibold uppercase tracking-wider text-muted">{SPORT_NAME[sport]}</h3>
        {sites.length > 1 &&
          sites.map((s) => (
            <button key={s.site} type="button" onClick={() => setSite(s.site)} className={`min-h-8 rounded-full border px-2.5 text-xs ${slate?.site === s.site ? "border-primary text-primary" : "border-border text-muted"}`}>
              {SITE_NAME[s.site]}
            </button>
          ))}
      </div>
      {slate ? <SlateCard key={`${slate.sport}-${slate.site}-${slate.slateDate}`} slate={slate} view={view} /> : <p className="mt-2 text-sm text-muted">No {SPORT_NAME[sport]} slate has been read yet{sport === "mlb" ? " (it is the off-season)" : ""}.</p>}
    </div>
  );
}

/** "DFS salaries": the current slate's salaries and DFF's projections, how far to trust them, and where they come from. */
export function DfsSalaries({ sports }: { sports: DfsSport[] }) {
  const fetchView = useServerFn(loadDfsSalaries);
  const [view, setView] = useState<DfsView | null | undefined>(undefined);
  const key = sports.join(",");
  useEffect(() => {
    let alive = true;
    fetchView({ data: { sports: key.split(",") as DfsSport[] } })
      .then((v) => alive && setView(v ?? null))
      .catch(() => alive && setView(null));
    return () => {
      alive = false;
    };
  }, [fetchView, key]);
  return (
    <section className="rounded-xl border border-border bg-surface px-4 py-4">
      <p className="text-xs uppercase tracking-wider text-muted">DFS salaries</p>
      <h2 className="mt-1 text-lg font-semibold">The current daily-fantasy slate: salaries, one site's projections, and how far to trust them</h2>
      {view === undefined && <p className="mt-2 text-sm text-muted">Reading the stored slates…</p>}
      {view === null && <p className="mt-2 text-sm text-muted">The DFS salaries could not be read just now.</p>}
      {view && (
        <>
          {view.stopped && (
            <p className="mt-2 text-sm text-down">
              {view.source} {view.stopped.why} on {new Date(view.stopped.at).toLocaleString("en-US")}, so the site stopped asking it. The figures below are the last ones read.
            </p>
          )}
          <p className="mt-2 max-w-3xl text-sm text-muted">
            Numbers only: salaries, Daily Fantasy Fuel's own projection and points per $1,000 of salary. Nothing here is a pick, a lock or a lineup, and no entry or stake is suggested.
          </p>
          <div className="mt-3 space-y-4">
            {sports.map((s) => (
              <SportBlock key={s} sport={s} view={view} />
            ))}
          </div>
          <Fold summary="Where these figures come from" hint="source, what is left out, the test" className="mt-3" inset>
            <div className="space-y-1 text-xs text-muted">
              <p>Salaries and projections: Daily Fantasy Fuel's public projections pages (one page per sport and site), read by the site's collector at most once every 2 hours, never on a page view. Its robots file allows these pages. A refusal or a bot check stops the site asking it for good, and the stop is shown here.</p>
              <p>Only the top {DFF_PUBLIC_ROWS} players by DFF's projection are public; the rest need an account, which this site does not create. DraftKings itself is never asked anything (it refused automated reads).</p>
              <p>Every read is kept, so salaries and projections build a history. After each DraftKings slate, NFL players are scored from nflverse's weekly statistics and NHL players from the NHL's own box scores, by DraftKings' published scoring (defenses and kickers are left out; NHL short-handed and shootout bonuses are not in the box score). NBA and MLB cannot be scored: the site has no free box-score source for them that it may read.</p>
              <p>
                The test ({view.registerId}, written down before any slate was graded): over the first {DFS_MIN_SLATES} graded DraftKings slates per sport, does DFF's projection rank actual points better than the salary alone, and miss by less than a salary-only estimate, each with t of at least 2? Only the 25 public players can be compared, so the test is about ordering DFF's own top 25.
              </p>
            </div>
          </Fold>
        </>
      )}
    </section>
  );
}
