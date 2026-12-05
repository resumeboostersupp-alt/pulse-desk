import { useEffect, useMemo, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { Fold } from "@/components/ui/fold";
import { loadNflverseUsageView, type NflverseUsageView, type Pos, type UsageLine, type UsagePlayer } from "@/lib/nflverse-usage.functions";

const POSITIONS: Pos[] = ["QB", "RB", "WR", "TE"];
const ok = (x: number | null | undefined): x is number => typeof x === "number" && Number.isFinite(x);
const whole = (x: number | null | undefined) => (ok(x) ? Math.round(x).toLocaleString("en-US") : "–");
const share = (x: number | null | undefined) => (ok(x) ? `${Math.round(x * 100)}%` : "–");
const points = (x: number | null | undefined) => (ok(x) ? `${x > 0 ? "+" : x < 0 ? "−" : ""}${Math.abs(Math.round(x * 100))} pts` : "–");
const fixed = (x: number | null | undefined, d = 1) => (ok(x) ? x.toFixed(d) : "–");
const signed = (x: number | null | undefined, d = 1) => (ok(x) ? `${x > 0 ? "+" : x < 0 ? "−" : ""}${Math.abs(x).toFixed(d)}` : "–");
const tone = (x: number | null | undefined) => (!ok(x) || Math.round(x * 100) === 0 ? "" : x > 0 ? "text-up" : "text-down");
const when = (iso: string | null) => {
  const t = iso ? Date.parse(iso) : NaN;
  return Number.isFinite(t) ? new Date(t).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) : "–";
};

type Column = { key: string; label: string; title: string; get: (l: UsageLine) => number | null; show: (x: number | null) => string };
const COLUMNS: Column[] = [
  { key: "snapPct", label: "Snap share", title: "Share of the team's offensive snaps he was on the field for. The season figure is his average over games with a snap record.", get: (l) => l.snapPct, show: share },
  { key: "targets", label: "Targets", title: "Passes thrown to him", get: (l) => l.targets, show: whole },
  { key: "targetShare", label: "Target share", title: "His share of the team's targets", get: (l) => l.targetShare, show: share },
  { key: "carries", label: "Carries", title: "Rushing attempts", get: (l) => l.carries, show: whole },
  { key: "airYards", label: "Air yards", title: "Yards the ball travelled in the air on passes thrown to him, caught or not", get: (l) => l.airYards, show: whole },
  { key: "receptions", label: "Catches", title: "Receptions", get: (l) => l.receptions, show: whole },
  { key: "recYards", label: "Rec. yards", title: "Receiving yards", get: (l) => l.recYards, show: whole },
  { key: "rushYards", label: "Rush yards", title: "Rushing yards", get: (l) => l.rushYards, show: whole },
  { key: "tds", label: "TDs", title: "Rushing and receiving touchdowns", get: (l) => l.tds, show: whole },
  { key: "passAtt", label: "Pass att.", title: "Pass attempts", get: (l) => l.passAtt, show: whole },
  { key: "passYards", label: "Pass yards", title: "Passing yards", get: (l) => l.passYards, show: whole },
  { key: "passTds", label: "Pass TDs", title: "Passing touchdowns", get: (l) => l.passTds, show: whole },
];

type Sort = { key: string; down: boolean };
const sortValue = (p: UsagePlayer, key: string): number | string | null => {
  if (key === "name") return p.name;
  if (key === "snapChange") return p.snapChange;
  return COLUMNS.find((c) => c.key === key)?.get(p.week) ?? null;
};

function ChangeList({ title, rows }: { title: string; rows: UsagePlayer[] }) {
  return (
    <div className="min-w-0 flex-1 rounded-xl border border-border bg-bg px-3 py-2">
      <p className="text-xs text-muted">{title}</p>
      {rows.length === 0 && <p className="mt-1 text-sm text-muted">None to show.</p>}
      <ul className="mt-1 divide-y divide-border">
        {rows.map((p) => (
          <li key={p.id} className="flex flex-wrap items-baseline gap-x-2 py-1 text-sm">
            <span className="font-medium">{p.name}</span>
            <span className="text-xs text-muted">{p.team} {p.pos}</span>
            <span className="ml-auto font-mono text-xs">
              {share(p.prevSnapPct)} → {share(p.week.snapPct)} <span className={tone(p.snapChange)}>{points(p.snapChange)}</span>
            </span>
            <span className="w-full text-xs text-muted">against week {whole(p.prevWeek)}, his last game before this one</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Player usage from nflverse: the latest played week beside the season to date. Facts about past games, shown for context only. */
export function NflverseUsage() {
  const fetchView = useServerFn(loadNflverseUsageView);
  const [view, setView] = useState<NflverseUsageView | null | undefined>(undefined);
  const [team, setTeam] = useState("all");
  const [pos, setPos] = useState<Pos | "all">("all");
  const [sort, setSort] = useState<Sort>({ key: "snapPct", down: true });
  const [all, setAll] = useState(false);
  useEffect(() => {
    let alive = true;
    fetchView()
      .then((v) => alive && setView(v ?? null))
      .catch(() => alive && setView(null));
    return () => {
      alive = false;
    };
  }, [fetchView]);

  const summary = view?.summary ?? null;
  const teams = useMemo(() => [...new Set((summary?.players ?? []).map((p) => p.team).filter(Boolean))].sort(), [summary]);
  const shown = useMemo(() => {
    const rows = (summary?.players ?? []).filter((p) => (team === "all" || p.team === team) && (pos === "all" || p.pos === pos));
    return [...rows].sort((a, b) => {
      const x = sortValue(a, sort.key);
      const y = sortValue(b, sort.key);
      // Missing values always sink to the bottom.
      if (x == null || y == null) return x == null && y == null ? a.name.localeCompare(b.name) : x == null ? 1 : -1;
      const d = typeof x === "string" || typeof y === "string" ? String(x).localeCompare(String(y)) : x - y;
      return (sort.down ? -d : d) || a.name.localeCompare(b.name);
    });
  }, [summary, team, pos, sort]);
  const moved = useMemo(() => shown.filter((p) => ok(p.snapChange) && Math.round(p.snapChange * 100) !== 0), [shown]);
  const risers = useMemo(() => [...moved].filter((p) => (p.snapChange as number) > 0).sort((a, b) => (b.snapChange as number) - (a.snapChange as number)).slice(0, 6), [moved]);
  const fallers = useMemo(() => [...moved].filter((p) => (p.snapChange as number) < 0).sort((a, b) => (a.snapChange as number) - (b.snapChange as number)).slice(0, 6), [moved]);
  const withNgs = shown.filter((p) => p.ngs);
  const limit = all ? shown.length : 40;
  const head = (key: string, label: string, title: string, right = true) => (
    <th key={key} className={`py-1 pr-3 font-normal ${right ? "text-right" : ""}`} aria-sort={sort.key === key ? (sort.down ? "descending" : "ascending") : undefined}>
      <button type="button" title={title} onClick={() => setSort((s) => ({ key, down: s.key === key ? !s.down : key !== "name" }))} className="cursor-pointer whitespace-nowrap underline-offset-2 hover:underline">
        {label}
        {sort.key === key ? (sort.down ? " ↓" : " ↑") : ""}
      </button>
    </th>
  );
  const pill = (on: boolean) => `min-h-9 rounded-lg border px-3 text-xs ${on ? "border-primary text-primary" : "border-border text-muted"}`;

  return (
    <section className="rounded-xl border border-border bg-surface">
      <div className="border-b border-border px-4 py-3">
        <h2 className="text-sm font-medium">How much each player was used</h2>
        <p className="text-xs text-muted">
          Quarterbacks, running backs, receivers and tight ends: snaps, targets, carries and yards in the latest played week, with the season so far beside each figure. From nflverse, a free community-kept record of NFL games.
        </p>
      </div>
      <div className="px-4 py-3">
        {view === undefined && <p className="text-sm text-muted">Reading the latest usage figures…</p>}
        {view === null && <p className="text-sm text-muted">The usage figures could not be read just now.</p>}
        {view && view.note && <p className="mb-2 text-xs text-muted">{view.note}</p>}
        {view && !summary && !view.note && <p className="text-sm text-muted">No usage figures have been read yet.</p>}
        {summary && (
          <>
            <p className="text-sm">
              <span className="font-semibold">Week {whole(summary.week)} of the {whole(summary.season).replace(",", "")} season</span>, read {when(view?.readAt ?? null)}. {whole(summary.teamsInWeek)} of 32 teams have a game in this week's file so far; {whole(summary.players.length)} players listed.
            </p>
            {summary.snapWeek != null && summary.snapWeek < summary.week && <p className="mt-1 text-xs text-muted">Snap counts only reach week {whole(summary.snapWeek)} so far, so snap share for week {whole(summary.week)} shows “–” until that file catches up.</p>}
            {summary.snapWeek == null && <p className="mt-1 text-xs text-muted">The snap-count file was not read, so snap share shows “–”.</p>}
            {summary.leftOut.length > 0 && <p className="mt-1 text-xs text-muted">Left out of this read: {summary.leftOut.join("; ")}.</p>}

            <div className="mt-3 flex flex-wrap items-center gap-2">
              <label className="text-xs text-muted">
                Team{" "}
                <select value={team} onChange={(e) => setTeam(e.target.value)} className="ml-1 min-h-9 rounded-lg border border-border bg-bg px-2 text-sm text-fg">
                  <option value="all">All teams</option>
                  {teams.map((t) => (
                    <option key={t} value={t}>{t}</option>
                  ))}
                </select>
              </label>
              <div className="flex flex-wrap gap-1" role="group" aria-label="Position">
                <button type="button" className={pill(pos === "all")} aria-pressed={pos === "all"} onClick={() => setPos("all")}>All positions</button>
                {POSITIONS.map((p) => (
                  <button key={p} type="button" className={pill(pos === p)} aria-pressed={pos === p} onClick={() => setPos(p)}>{p}</button>
                ))}
              </div>
            </div>

            <h3 className="mt-4 text-sm font-medium">Biggest changes in snap share this week</h3>
            <p className="text-xs text-muted">This week's share of the team's offensive snaps against the player's previous game, for the team and position chosen above. A change can come from an injury (his or a team-mate's), a blowout, or a real change of role; the figures do not say which.</p>
            <div className="mt-2 flex flex-col gap-2 sm:flex-row">
              <ChangeList title="On the field more" rows={risers} />
              <ChangeList title="On the field less" rows={fallers} />
            </div>

            <h3 className="mt-4 text-sm font-medium">Week {whole(summary.week)}, with the season to date</h3>
            <p className="text-xs text-muted">Each cell is this week's figure, then the season's in grey. Tap a column heading to sort by this week's figure.</p>
            {shown.length === 0 && <p className="mt-2 text-sm text-muted">No players match this team and position.</p>}
            {shown.length > 0 && (
              <div className="mt-2 overflow-x-auto">
                <table className="w-full min-w-[1180px] text-left text-sm">
                  <thead className="text-xs text-muted">
                    <tr>
                      {head("name", "Player", "Sort by name", false)}
                      {head(COLUMNS[0].key, COLUMNS[0].label, COLUMNS[0].title)}
                      {head("snapChange", "Change", "This week's snap share minus his previous game's, in percentage points")}
                      {COLUMNS.slice(1).map((c) => head(c.key, c.label, c.title))}
                    </tr>
                  </thead>
                  <tbody>
                    {shown.slice(0, limit).map((p) => (
                      <tr key={p.id} className="border-t border-border">
                        <td className="py-1 pr-3 whitespace-nowrap">
                          <span className="font-medium">{p.name}</span> <span className="text-xs text-muted">{p.team} {p.pos} · {whole(p.season.games)} {p.season.games === 1 ? "game" : "games"}</span>
                        </td>
                        <td className="py-1 pr-3 text-right font-mono whitespace-nowrap">{share(p.week.snapPct)} <span className="text-xs text-muted">{share(p.season.snapPct)}</span></td>
                        <td className={`py-1 pr-3 text-right font-mono whitespace-nowrap ${tone(p.snapChange)}`}>{points(p.snapChange)}</td>
                        {COLUMNS.slice(1).map((c) => (
                          <td key={c.key} className="py-1 pr-3 text-right font-mono whitespace-nowrap">
                            {c.show(c.get(p.week))} <span className="text-xs text-muted">{c.show(c.get(p.season))}</span>
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            {shown.length > 40 && (
              <button type="button" className={`mt-2 ${pill(false)}`} onClick={() => setAll((x) => !x)}>
                {all ? "Show the first 40" : `Show all ${shown.length} players`}
              </button>
            )}

            {withNgs.length > 0 && (
              <Fold summary="Next Gen Stats for these players" hint={`${withNgs.length} with a figure`} className="mt-3" inset>
                <p className="text-xs text-muted">From the league's player-tracking chips, as republished by nflverse. The league only lists players above a minimum workload, so most cells are empty. This week's figure, then the season's in grey.</p>
                <div className="mt-2 overflow-x-auto">
                  <table className="w-full min-w-[560px] text-left text-sm">
                    <thead className="text-xs text-muted">
                      <tr>
                        <th className="py-1 pr-3 font-normal">Player</th>
                        <th className="py-1 pr-3 text-right font-normal" title="Average yards between a receiver and the nearest defender when the pass arrives">Separation (yards)</th>
                        <th className="py-1 pr-3 text-right font-normal" title="Average seconds from the snap to the throw">Time to throw (seconds)</th>
                        <th className="py-1 text-right font-normal" title="Rushing yards gained beyond what the blocking and the defenders' positions predicted">Rush yards over expected</th>
                      </tr>
                    </thead>
                    <tbody>
                      {withNgs.slice(0, all ? withNgs.length : 60).map((p) => (
                        <tr key={p.id} className="border-t border-border">
                          <td className="py-1 pr-3 whitespace-nowrap"><span className="font-medium">{p.name}</span> <span className="text-xs text-muted">{p.team} {p.pos}</span></td>
                          <td className="py-1 pr-3 text-right font-mono whitespace-nowrap">{fixed(p.ngs?.separation)} <span className="text-xs text-muted">{fixed(p.ngs?.separationSeason)}</span></td>
                          <td className="py-1 pr-3 text-right font-mono whitespace-nowrap">{fixed(p.ngs?.timeToThrow, 2)} <span className="text-xs text-muted">{fixed(p.ngs?.timeToThrowSeason, 2)}</span></td>
                          <td className="py-1 text-right font-mono whitespace-nowrap">{signed(p.ngs?.rushOverExpected, 0)} <span className="text-xs text-muted">{signed(p.ngs?.rushOverExpectedSeason, 0)}</span></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </Fold>
            )}
          </>
        )}
        <div className="mt-3 space-y-1 text-xs text-muted">
          <p>Usage is a fact about games already played, not a projection of the next one.</p>
          <p>This site's player projections do not use these figures, and no test here has shown that they improve them.</p>
          <p>nflverse is kept up by volunteers. Its files can lag a game by a day or more, so the latest week may be missing games or whole files; a missing figure shows “–”.</p>
          <p>Source: nflverse-data release files (snap counts from Pro Football Reference, weekly player statistics, NFL Next Gen Stats), CC-BY. Read at most once every 12 hours.</p>
        </div>
      </div>
    </section>
  );
}
