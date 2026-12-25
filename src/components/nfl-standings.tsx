import { Fold } from "@/components/ui/fold";
import { ReadAt } from "@/components/ui/read-at";
import type { NflCore } from "@/lib/nfl-desk.functions";
import { DIVISIONS, orderTeams, playoffPicture, recText, standings } from "@/lib/nfl-standings";

const diff = (x: number) => `${x > 0 ? "+" : x < 0 ? "−" : ""}${Math.abs(x)}`;

/**
 * Standings by division and the playoff picture "if the season ended today", counted from the final scores in the
 * desk's read of nflverse's games file. Facts, not forecasts: no playoff chance is shown, because none is tested.
 */
export function NflStandings({ core, readAt, onTeam }: { core: NflCore; readAt: string | null; onTeam: (team: string) => void }) {
  const rows = standings(core.teams);
  const played = rows.some((r) => r.overall.w + r.overall.l + r.overall.t > 0);
  const picture = playoffPicture(core.teams);
  const anyTie = picture.some((p) => p.seeds.some((s) => s.tieNote));
  const TeamBtn = ({ t }: { t: string }) => (
    <button type="button" className="cell-tap underline-offset-2 hover:underline" onClick={() => onTeam(t)}>{t}</button>
  );
  return (
    <section className="rounded-xl border border-border bg-surface">
      <div className="px-4 py-3">
        <h2 className="text-sm font-medium">Standings and the playoff picture, {core.season}</h2>
        <p className="mt-1 text-xs text-muted">
          Counted from final scores in nflverse's games file <ReadAt at={readAt} every="6 hours" />. "If the season ended today" is a fact about the table, not a forecast: the site shows no playoff chances because none has been tested.
        </p>
      </div>
      {!played ? (
        <p className="border-t border-border px-4 py-3 text-sm text-muted">No regular-season game of {core.season} has a final score yet, so there are no standings to show.</p>
      ) : (
        <>
          <div className="grid grid-cols-1 gap-3 border-t border-border px-4 py-3 md:grid-cols-2">
            {picture.map((p) => (
              <div key={p.conference} className="min-w-0">
                <h3 className="text-sm font-medium">{p.conference}: if the season ended today</h3>
                <ol className="mt-1 space-y-0.5 text-sm">
                  {p.seeds.map((s) => (
                    <li key={s.team} className="flex items-baseline justify-between gap-2 border-t border-border py-0.5">
                      <span className="min-w-0">
                        <span className="inline-block w-5 font-mono text-xs text-muted">{s.seed}</span>
                        <TeamBtn t={s.team} /> <span className="text-xs text-muted">{s.how === "division leader" ? s.division.slice(4) : "wild card"}</span>
                      </span>
                      <span className="font-mono text-xs">{recText(s.overall)}{s.tieNote ? "*" : ""}</span>
                    </li>
                  ))}
                </ol>
                {p.hunt.length > 0 && (
                  <p className="mt-1 text-xs text-muted">
                    Next in line: {p.hunt.map((h) => `${h.team} ${recText(h.overall)} (${h.gamesBack === 0 ? "level" : `${h.gamesBack} back`})`).join(", ")}.
                  </p>
                )}
              </div>
            ))}
          </div>
          {anyTie && <p className="px-4 pb-2 text-xs text-muted">* Level on record: placed by a shortened version of the NFL's tie-breakers (head-to-head, division record, conference record, point differential). The league's full list is longer, so a close call may change.</p>}
          <Fold summary="All eight divisions" hint="record, division, points, streak, last five, against the spread" className="border-t border-border">
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              {Object.keys(DIVISIONS).map((d) => (
                <div key={d} className="min-w-0 overflow-x-auto">
                  <h3 className="text-xs font-medium uppercase tracking-wider text-muted">{d}</h3>
                  <table className="mt-1 w-full min-w-[340px] text-left text-sm">
                    <thead className="text-xs text-muted">
                      <tr>
                        <th className="py-1 pr-2 font-normal">Team</th>
                        <th className="py-1 pr-2 text-right font-normal">W-L</th>
                        <th className="py-1 pr-2 text-right font-normal">Div</th>
                        <th className="py-1 pr-2 text-right font-normal" title="Points scored minus points allowed">Pts +/−</th>
                        <th className="py-1 pr-2 text-right font-normal">Streak</th>
                        <th className="py-1 text-right font-normal" title="Against the spread in the games file: covered-failed-pushed">ATS</th>
                      </tr>
                    </thead>
                    <tbody className="font-mono text-xs">
                      {orderTeams(rows.filter((r) => r.division === d), core.teams).map((r) => (
                        <tr key={r.team} className="border-t border-border">
                          <td className="py-1 pr-2 font-sans text-sm"><TeamBtn t={r.team} /> <span className="text-xs text-muted">{r.last5.join("")}</span></td>
                          <td className="py-1 pr-2 text-right">{recText(r.overall)}</td>
                          <td className="py-1 pr-2 text-right">{recText(r.div)}</td>
                          <td className={`py-1 pr-2 text-right ${r.pointsFor > r.pointsAgainst ? "text-up" : r.pointsFor < r.pointsAgainst ? "text-down" : ""}`}>{diff(r.pointsFor - r.pointsAgainst)}</td>
                          <td className="py-1 pr-2 text-right">{r.streak}</td>
                          <td className="py-1 text-right">{recText(r.ats)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ))}
            </div>
          </Fold>
        </>
      )}
    </section>
  );
}
