import { fmtSigned } from "@/components/ui/format";
import type { NflCore, TeamView } from "@/lib/nfl-desk.functions";
import { shortAnswer } from "@/components/nfl-answer";
import { divisionOf, orderTeams, recText, standings } from "@/lib/nfl-standings";

const ok = (x: number | null | undefined): x is number => typeof x === "number" && Number.isFinite(x);
const ord = (x: number | null | undefined) => (ok(x) ? `${x}${x % 100 >= 11 && x % 100 <= 13 ? "th" : ["th", "st", "nd", "rd"][x % 10] ?? "th"}` : "–");
const epa = (x: number | null | undefined) => (ok(x) ? fmtSigned(x, 3) : "–");
const whole = (x: number | null | undefined) => (ok(x) ? Math.round(x).toLocaleString("en-US") : "–");

/** One team: rating, EPA per play and ranks, the season's games, the depth chart and the injury report. */
export function NflTeamPage({ core, team, onClose, onTeam, onGame }: { core: NflCore; team: string; onClose: () => void; onTeam: (team: string) => void; onGame?: (id: string) => void }) {
  const t = core.teams.find((x) => x.team === team);
  if (!t) return <p className="text-sm text-muted">No figures for {team}.</p>;
  const row = standings(core.teams).find((r) => r.team === team) ?? null;
  const division = divisionOf(team);
  const place = division ? orderTeams(standings(core.teams).filter((r) => r.division === division), core.teams).findIndex((r) => r.team === team) + 1 : 0;
  const next = core.matchups.find((m) => !m.played && (m.home.team === team || m.away.team === team));
  const rows: Array<[string, number | null | undefined, number | null | undefined, string]> = [
    ["Offense, all plays", t.epa?.off, t.ranks.off, "Expected points added per play on offense; higher is better."],
    ["Defense, all plays", t.epa?.def, t.ranks.def, "Expected points the opponent added per play; lower is better."],
    ["Net (offense minus defense)", t.epa?.net, t.ranks.net, ""],
    ["Passing offense", t.epa?.passOff, t.ranks.passOff, "Pass attempts and sacks."],
    ["Rushing offense", t.epa?.rushOff, t.ranks.rushOff, ""],
    ["Pass defense", t.epa?.passDef, t.ranks.passDef, ""],
    ["Run defense", t.epa?.rushDef, t.ranks.rushDef, ""],
  ];
  return (
    <section className="rounded-xl border border-border bg-surface">
      <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-border px-4 py-3">
        <div>
          <h2 className="text-lg font-semibold">{t.name}</h2>
          <p className="text-xs text-muted">
            {t.record.w}-{t.record.l}{t.record.t ? `-${t.record.t}` : ""} in {core.season} · Elo {whole(t.elo)} ({ord(t.eloRank)} of 32
            {ok(t.eloBefore) ? `, ${t.elo - t.eloBefore >= 0 ? "+" : "−"}${Math.abs(Math.round(t.elo - t.eloBefore))} from the last game` : ""}) · last starting QB {t.lastQb?.name ?? "–"}
          </p>
        </div>
        <button type="button" className="min-h-9 rounded-lg border border-border px-3 text-xs text-muted" onClick={onClose}>Back to this week's games</button>
      </div>
      <div className="border-b border-border px-4 py-3">
        <h3 className="text-sm font-medium">The season so far</h3>
        {row && row.overall.w + row.overall.l + row.overall.t > 0 ? (
          <p className="mt-1 text-sm">
            {recText(row.overall)}{division && place ? `, ${ord(place)} in the ${division}` : ""} · division {recText(row.div)} · points {row.pointsFor}-{row.pointsAgainst} ({row.pointsFor - row.pointsAgainst >= 0 ? "+" : "−"}{Math.abs(row.pointsFor - row.pointsAgainst)}) · streak {row.streak} · last five {row.last5.join(" ") || "–"} · against the spread {recText(row.ats)}
          </p>
        ) : (
          <p className="mt-1 text-sm text-muted">No regular-season game has a final score yet.</p>
        )}
        <Trend t={t} />
        {next && onGame && (
          <button type="button" className="mt-2 min-h-9 rounded-lg border border-border px-3 text-xs" onClick={() => onGame(next.id)}>
            Next game: {next.away.team} {next.neutral ? "vs" : "at"} {next.home.team} · {shortAnswer(next)}
          </button>
        )}
      </div>
      <div className="grid grid-cols-1 gap-4 px-4 py-3 lg:grid-cols-2">
        <div>
          <h3 className="text-sm font-medium">EPA per play, recent games weighted more</h3>
          <p className="text-xs text-muted">Over the last {t.epa?.games ?? "–"} games (last season's count half). Rank 1 is the league's best.</p>
          <table className="mt-1 w-full text-left text-sm">
            <tbody>
              {rows.map(([label, v, r, title]) => (
                <tr key={label} className="border-t border-border" title={title}>
                  <th scope="row" className="text-left font-normal py-1 pr-2">{label}</th>
                  <td className="py-1 pr-2 text-right font-mono">{epa(v)}</td>
                  <td className="py-1 text-right font-mono text-muted">{ord(r)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {next && (
            <p className="mt-2 text-sm">
              Next: {next.home.team === team ? `home against ${next.away.team}` : `away at ${next.home.team}`}. Market {next.market.home != null ? `${Math.round((next.home.team === team ? next.market.home : 1 - next.market.home) * 100)}%` : "–"} to win; the model (being tested) {next.model ? `${Math.round((next.home.team === team ? next.model.home : 1 - next.model.home) * 100)}%` : "–"}.
            </p>
          )}
          <h3 className="mt-3 text-sm font-medium">Depth chart</h3>
          <p className="text-xs text-muted">nflverse's newest snapshot{core.depthAt ? ` (${core.depthAt.slice(0, 10)})` : ""}.</p>
          <ul className="mt-1 text-sm">
            {(["QB", "RB", "WR", "TE"] as const).map((p) => (
              <li key={p}>
                <span className="text-xs text-muted">{p}</span> {t.depth[p].length ? t.depth[p].join(", ") : "–"}
              </li>
            ))}
          </ul>
          <h3 className="mt-3 text-sm font-medium">Injury report{core.injuryWeek ? `, week ${core.injuryWeek}` : ""}</h3>
          {t.injuries.length ? (
            <ul className="mt-1 text-sm">
              {t.injuries.map((i) => (
                <li key={`${i.id}-${i.name}`}>
                  <span className={/^(out|doubtful)/i.test(i.status) ? "text-down" : ""}>{i.status}</span> · {i.name} <span className="text-xs text-muted">{i.pos}{i.injury ? `, ${i.injury.toLowerCase()}` : ""}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-muted">No one listed with a game status.</p>
          )}
        </div>
        <div>
          <h3 className="text-sm font-medium">Season games</h3>
          <div className="overflow-x-auto">
            <table className="mt-1 w-full min-w-[360px] text-left text-sm">
              <thead className="text-xs text-muted">
                <tr>
                  <th className="py-1 pr-2 font-normal">Week</th>
                  <th className="py-1 pr-2 font-normal">Opponent</th>
                  <th className="py-1 pr-2 text-right font-normal">Score</th>
                  <th className="py-1 pr-2 text-right font-normal" title="Points this team was favoured by in the market's spread; negative when it was the underdog">Favoured by</th>
                  <th className="py-1 text-right font-normal">Elo after</th>
                </tr>
              </thead>
              <tbody className="font-mono text-xs">
                {t.games.map((g) => {
                  const result = ok(g.pts) && ok(g.oppPts) ? (g.pts > g.oppPts ? "W" : g.pts < g.oppPts ? "L" : "T") : null;
                  return (
                    <tr key={g.gameId} className="border-t border-border">
                      <td className="py-1 pr-2 font-sans">{g.type === "REG" ? g.week : g.type}</td>
                      <td className="py-1 pr-2 font-sans">
                        {g.home ? "vs " : "at "}
                        <button type="button" className="underline-offset-2 hover:underline" onClick={() => onTeam(g.opp)}>{g.opp}</button>
                      </td>
                      <td className={`py-1 pr-2 text-right ${result === "W" ? "text-up" : result === "L" ? "text-down" : ""}`}>{result ? `${result} ${g.pts}-${g.oppPts}` : "–"}</td>
                      <td className="py-1 pr-2 text-right">{ok(g.spread) ? (g.spread > 0 ? `+${g.spread}` : `${g.spread}`) : "–"}</td>
                      <td className="py-1 text-right">{whole(g.eloAfter)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </section>
  );
}

/**
 * The season's trend in one small chart: each played game's point margin as a bar (above the line a win), and the Elo
 * rating after it as a line. Facts about games already played; nothing is projected forward.
 */
function Trend({ t }: { t: TeamView }) {
  const games = t.games.filter((g) => g.pts != null && g.oppPts != null);
  if (games.length < 2) return null;
  const W = 640, H = 140, PAD = { l: 30, r: 34, t: 10, b: 18 };
  const pw = W - PAD.l - PAD.r, ph = H - PAD.t - PAD.b;
  const margins = games.map((g) => g.pts! - g.oppPts!);
  const top = Math.max(7, ...margins.map(Math.abs));
  const elos = games.map((g) => g.eloAfter).filter((e): e is number => typeof e === "number");
  const eLo = elos.length ? Math.min(...elos) - 10 : 1400, eHi = elos.length ? Math.max(...elos) + 10 : 1600;
  const step = pw / games.length;
  const x = (i: number) => PAD.l + step * (i + 0.5);
  const y = (m: number) => PAD.t + ph / 2 - (m / top) * (ph / 2);
  const ye = (e: number) => PAD.t + ph - ((e - eLo) / (eHi - eLo || 1)) * ph;
  const elo = games.map((g, i) => (typeof g.eloAfter === "number" ? `${x(i)},${ye(g.eloAfter)}` : null)).filter(Boolean).join(" ");
  return (
    <figure className="mt-2">
      <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full" role="img" aria-label={`${t.team}: point margin of each game and Elo after it`}>
        <line x1={PAD.l} x2={W - PAD.r} y1={y(0)} y2={y(0)} stroke="var(--color-border)" strokeWidth={1} />
        <text x={PAD.l - 4} y={y(top) + 4} textAnchor="end" fontSize="9" fill="var(--color-muted)">+{top}</text>
        <text x={PAD.l - 4} y={y(-top)} textAnchor="end" fontSize="9" fill="var(--color-muted)">−{top}</text>
        {margins.map((m, i) => (
          <rect key={games[i].gameId} x={x(i) - step * 0.3} width={step * 0.6} y={Math.min(y(0), y(m))} height={Math.max(1, Math.abs(y(m) - y(0)))} fill={m > 0 ? "var(--color-up)" : m < 0 ? "var(--color-down)" : "var(--color-muted)"} opacity={0.7}>
            <title>{`Week ${games[i].week} ${games[i].home ? "vs" : "at"} ${games[i].opp}: ${games[i].pts}-${games[i].oppPts}`}</title>
          </rect>
        ))}
        {elo && <polyline points={elo} fill="none" stroke="var(--color-primary)" strokeWidth={1.5} />}
        {elos.length > 0 && (
          <>
            <text x={W - PAD.r + 4} y={ye(eHi - 10) + 3} fontSize="9" fill="var(--color-primary)">{Math.round(eHi - 10)}</text>
            <text x={W - PAD.r + 4} y={ye(eLo + 10) + 3} fontSize="9" fill="var(--color-primary)">{Math.round(eLo + 10)}</text>
          </>
        )}
        {games.map((g, i) => (
          <text key={`w${g.gameId}`} x={x(i)} y={H - 4} textAnchor="middle" fontSize="8" fill="var(--color-muted)">{g.type === "REG" ? g.week : g.type}</text>
        ))}
      </svg>
      <figcaption className="text-xs text-muted">Bars: point margin of each game (green a win, red a loss). Line: Elo rating after each game (scale on the right). Week numbers below.</figcaption>
    </figure>
  );
}
