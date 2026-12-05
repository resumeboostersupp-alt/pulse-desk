import { useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { Fold } from "@/components/ui/fold";
import { ReadAt } from "@/components/ui/read-at";
import { loadNflPropsContextView, type NflPropsContextView, type PropSide } from "@/lib/nfl-desk.functions";

const ok = (x: number | null | undefined): x is number => typeof x === "number" && Number.isFinite(x);
const share = (x: number | null | undefined) => (ok(x) ? `${Math.round(x * 100)}%` : "–");
const one = (x: number | null | undefined) => (ok(x) ? x.toFixed(1) : "–");
const ord = (x: number | null | undefined) => (ok(x) ? `${x}${x % 100 >= 11 && x % 100 <= 13 ? "th" : ["th", "st", "nd", "rd"][x % 10] ?? "th"}` : "–");
const change = (x: number | null | undefined) => (ok(x) && Math.round(x * 100) !== 0 ? `${x > 0 ? "+" : "−"}${Math.abs(Math.round(x * 100))}` : "–");

function SideTable({ s }: { s: PropSide }) {
  return (
    <div className="min-w-0">
      <p className="text-sm font-medium">{s.team} against {s.opp}'s defense</p>
      <p className="text-xs text-muted">
        {s.opp} gave up to backs {one(s.oppAllowed.RB?.perGame)} pts/game ({ord(s.oppAllowed.RB?.rank)} most), receivers {one(s.oppAllowed.WR?.perGame)} ({ord(s.oppAllowed.WR?.rank)}), tight ends {one(s.oppAllowed.TE?.perGame)} ({ord(s.oppAllowed.TE?.rank)}). EPA ranks: pass D {ord(s.oppPassDefRank)}, run D {ord(s.oppRushDefRank)} (1st = best defense).
      </p>
      {s.out.length > 0 && <p className="text-xs"><span className="text-down">Out or doubtful:</span> {s.out.join(", ")}</p>}
      {s.players.length ? (
        <div className="overflow-x-auto">
          <table className="mt-1 w-full min-w-[460px] text-left text-sm">
            <thead className="text-xs text-muted">
              <tr>
                <th className="py-1 pr-2 font-normal">Player</th>
                <th className="py-1 pr-2 text-right font-normal" title="Share of offensive snaps, last week then season">Snaps</th>
                <th className="py-1 pr-2 text-right font-normal" title="Change in snap share from his previous game, in points">Change</th>
                <th className="py-1 pr-2 text-right font-normal" title="Share of team targets, last week then season">Target share</th>
                <th className="py-1 text-right font-normal" title="Carries and targets last week, then per game this season">Carries / targets</th>
              </tr>
            </thead>
            <tbody className="font-mono text-xs">
              {s.players.map((p) => (
                <tr key={p.id} className="border-t border-border">
                  <td className="py-1 pr-2 font-sans whitespace-nowrap">{p.name} <span className="text-muted">{p.pos}</span></td>
                  <td className="py-1 pr-2 text-right">{share(p.snapWeek)} <span className="text-muted">{share(p.snapSeason)}</span></td>
                  <td className="py-1 pr-2 text-right">{change(p.snapChange)}</td>
                  <td className="py-1 pr-2 text-right">{share(p.targetShareWeek)} <span className="text-muted">{share(p.targetShareSeason)}</span></td>
                  <td className="py-1 text-right">{p.carriesWeek}/{p.targetsWeek} <span className="text-muted">{one(p.carriesPerGame)}/{one(p.targetsPerGame)}</span></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="text-xs text-muted">No usage figures for this team yet.</p>
      )}
    </div>
  );
}

/** Context for this week's player props: usage trends and the opponent's defense by position. Facts about past games, not picks. */
export function NflPropsContext() {
  const fetchView = useServerFn(loadNflPropsContextView);
  const [view, setView] = useState<NflPropsContextView | null | undefined>(undefined);
  useEffect(() => {
    let alive = true;
    fetchView()
      .then((v) => alive && setView(v ?? null))
      .catch(() => alive && setView(null));
    return () => {
      alive = false;
    };
  }, [fetchView]);
  const ctx = view?.context ?? null;
  return (
    <section className="rounded-xl border border-border bg-surface">
      <div className="border-b border-border px-4 py-3">
        <h2 className="text-sm font-medium">Props context: who is getting the ball, and against whom</h2>
        <p className="text-xs text-muted">
          For each game still to be played this week: the backs, receivers and tight ends with the most snaps, last week beside the season, and what the opponent's defense has given up to each position. Facts about games already played; not a projection and not a pick.
        </p>
        {view && (
          <p className="mt-1 text-xs text-muted">
            Usage from nflverse <ReadAt at={view.usageReadAt} every="12 hours" />{ctx?.usageWeek ? ` (through week ${ctx.usageWeek})` : ""}; defenses from this site's box scores{ctx?.allowedThrough ? ` through week ${ctx.allowedThrough}` : ""} and nflverse team statistics <ReadAt at={view.coreReadAt} every="6 hours" />.
          </p>
        )}
        {view?.note && <p className="mt-1 text-xs text-down">{view.note}</p>}
      </div>
      <div className="space-y-2 px-4 py-3">
        {view === undefined && <p className="text-sm text-muted">Reading usage and defenses…</p>}
        {view === null && <p className="text-sm text-muted">The props context could not be read just now.</p>}
        {view && !ctx && <p className="text-sm text-muted">No figures have been read yet.</p>}
        {ctx && !ctx.games.length && <p className="text-sm text-muted">No games left to play this week.</p>}
        {ctx?.games.map((g) => (
          <Fold key={g.id} summary={`${g.away.team} at ${g.home.team}`} hint={g.kickoff ? new Date(g.kickoff).toLocaleString(undefined, { weekday: "short", hour: "numeric", minute: "2-digit" }) : "–"} inset>
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              <SideTable s={g.away} />
              <SideTable s={g.home} />
            </div>
          </Fold>
        ))}
        <p className="text-xs text-muted">A defense's points given up count a tenth of a point per yard, six per touchdown and half per catch, against the league's average; rank 1st is the defense that gave up the most. Small samples move these a lot early in a season.</p>
      </div>
    </section>
  );
}
