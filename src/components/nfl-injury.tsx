// The NFL tab's "Injury news and who gains" (owner 2026-12-08): this week's injury report per team, and for each
// listed starter the teammates who stand to gain, with their share so far and the estimate with him out (nfl-injury.ts,
// register entry 2026-12-08-nfl-injury-benefit-forward). Built from the tab's existing pieces (Fold, Pill, ReadAt); the
// tab's own layout is left as it is.
import { useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { Fold } from "@/components/ui/fold";
import { Pill } from "@/components/ui/pill";
import { ReadAt } from "@/components/ui/read-at";
import { SleeperTrending } from "@/components/src1-readings";
import { fmtSigned } from "@/components/ui/format";
import { loadInjuryView, type BenefitCase, type Estimate, type InjuryRow, type InjuryView, type TeamInjuries, type TrailStep } from "@/lib/nfl-injury.functions";
import { statusSince, statusSource } from "@/lib/nfl-injury";

export const INJURY_SECTION_ID = "injury-news";

/** The one plain statement of what the estimate is, shown once in the section. */
export const INJURY_UNTESTED = "These are opportunity estimates (share of snaps, targets and carries), not points or betting forecasts. They are being tested on this season's remaining games before the site calls them better than reading the depth chart.";

const share = (x: number | null | undefined) => (x == null || !Number.isFinite(x) ? "–" : `${Math.round(x * 100)}%`);
const pts = (x: number | null | undefined) => (x == null || !Number.isFinite(x) ? "–" : fmtSigned(x * 100, 0, " pts"));
const weekday = (d: string) => {
  const t = Date.parse(`${d}T12:00:00Z`);
  return Number.isFinite(t) ? new Date(t).toLocaleDateString("en-US", { weekday: "short", timeZone: "UTC" }) : d;
};
const kick = (ms: number | null) => (ms == null ? "" : new Date(ms).toLocaleString("en-US", { weekday: "short", hour: "numeric", minute: "2-digit", timeZone: "America/New_York" }) + " ET");

/** Fold-title status: reserve codes stay upper case (IR, PUP, NFI), game statuses read lower case ("out"). */
export function statusWord(status: string): string {
  return /^(ir|pup|nfi)\b/i.test(status) ? status.toUpperCase() : status.toLowerCase();
}

/** "Wed DNP · Thu Limited · Fri Full" from the days the site read the report. */
export function trailWords(trail: TrailStep[], practice: string): string {
  const steps = trail.filter((s) => s.p);
  if (!steps.length) return practice || "–";
  return steps.map((s) => `${weekday(s.d)} ${s.p}`).join(" · ");
}

/** "from 3 games without him this season (1 he left early)" / "from 2 games without him last season" / "depth chart only". */
export function basisWords(e: Pick<Estimate, "basis" | "n" | "leftEarly">): string {
  if (e.basis === "depth chart only") return "depth chart only (stated rule)";
  return `from ${e.n} game${e.n === 1 ? "" : "s"} without him ${e.basis}${e.leftEarly ? ` (${e.leftEarly} he left early)` : ""}`;
}

/** Which share the line leads with: targets for pass catchers, carries for backs, snaps for a quarterback. */
function lead(e: Estimate, starterPos: string): { label: string; before: number | null; after: number | null } {
  if (starterPos === "QB" && e.pos === "QB") return { label: "snaps", before: e.before.snap, after: e.after.snap };
  if (e.pos === "RB") return { label: "carries", before: e.before.car, after: e.after.car };
  return { label: "targets", before: e.before.tgt, after: e.after.tgt };
}

function statusTone(r: Pick<InjuryRow, "status" | "reserve">): "down" | "accent" | "muted" {
  if (r.reserve || r.status === "Out") return "down";
  if (r.status === "Doubtful" || r.status === "Questionable") return "accent";
  return "muted";
}

function CaseView({ c }: { c: BenefitCase }) {
  return (
    <div className="mt-2 rounded-lg border border-border px-3 py-2">
      <p className="text-sm">
        <span className="font-medium">{c.starter.name}</span> <span className="text-muted">({c.starter.pos})</span> <Pill tone={c.ifSits ? "accent" : "down"}>{c.ifSits ? `if he sits · ${c.starter.status || "missed practice"}` : c.starter.status}</Pill>
        {c.starter.injury && <span className="text-xs text-muted"> · {c.starter.injury}</span>}
      </p>
      <p className="text-xs text-muted">
        His share so far ({c.games} game{c.games === 1 ? "" : "s"}): {share(c.own.snap)} of snaps, {share(c.own.opp)} of targets plus carries.
      </p>
      <div className="mt-1 overflow-x-auto">
        <table className="w-full min-w-[34rem] text-xs">
          <thead className="text-left text-muted">
            <tr>
              <th className="py-1 pr-2 font-normal">Who gains</th>
              <th className="py-1 pr-2 font-normal text-right">Snaps now → with him out</th>
              <th className="py-1 pr-2 font-normal text-right">Targets + carries</th>
              <th className="py-1 pr-2 font-normal text-right">Lead share</th>
              <th className="py-1 pr-2 font-normal text-right">Gain</th>
              <th className="py-1 font-normal">Basis</th>
            </tr>
          </thead>
          <tbody>
            {c.list.map((e) => {
              const l = lead(e, c.starter.pos);
              return (
                <tr key={e.key} className="border-t border-border">
                  <td className="py-1 pr-2">
                    <span className={e.key === c.top ? "font-medium" : ""}>{e.name}</span> <span className="text-muted">{e.pos}{e.fromDepth ? " · next on depth chart" : ""}</span>
                    {e.key === c.top && <span className="text-up"> · most to gain</span>}
                  </td>
                  <td className="py-1 pr-2 tabular-nums text-right">{share(e.before.snap)} → {share(e.after.snap)}</td>
                  <td className="py-1 pr-2 tabular-nums text-right">{share(e.before.opp)} → {share(e.after.opp)}</td>
                  <td className="py-1 pr-2 tabular-nums text-right">{l.label} {share(l.before)} → {share(l.after)}</td>
                  <td className={`py-1 pr-2 tabular-nums ${e.gain != null && Math.round(e.gain * 100) > 0 ? "text-up" : "text-muted"} text-right`}>{pts(e.gain)}</td>
                  <td className="py-1 text-muted">{basisWords(e)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/** "since Thu" (the New York day the site first read this status), shown under each status with its source. */
const sinceWords = (d: string | null) => (d ? `since ${weekday(d)} ${d.slice(5).replace("-", "/")}` : "");

function ReportTable({ rows, reportWeek, reserveWeek }: { rows: InjuryRow[]; reportWeek: number | null; reserveWeek: number | null }) {
  return (
    <div className="mt-2 overflow-x-auto">
      <table className="w-full min-w-[36rem] text-xs">
        <thead className="text-left text-muted">
          <tr>
            <th className="py-1 pr-2 font-normal">Player</th>
            <th className="py-1 pr-2 font-normal">Status</th>
            <th className="py-1 pr-2 font-normal" title="The practice word on each day the site read nflverse's report (it posts each day's report overnight)">Practice</th>
            <th className="py-1 pr-2 font-normal">Injury</th>
            <th className="py-1 pr-2 font-normal text-right" title="His share of the team's snaps so far this season, in games he played">Snaps so far</th>
            <th className="py-1 font-normal text-right" title="His share of the team's targets plus carries so far (backs, receivers, tight ends, quarterbacks)">Targets + carries</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.key} className="border-t border-border align-top">
              <td className="py-1 pr-2">
                <span className={r.starter ? "font-medium" : ""}>{r.name}</span> <span className="text-muted">{r.pos}{r.starter ? " · starter" : ""}</span>
                {r.headline && (
                  <a href={r.headline.url} target="_blank" rel="noopener noreferrer" className="block text-primary underline-offset-2 hover:underline">{r.headline.outlet}: {r.headline.title}</a>
                )}
              </td>
              <td className="py-1 pr-2">
                {r.reserve || r.status ? <Pill tone={statusTone(r)}>{r.reserve ?? r.status}</Pill> : <span className="text-muted">no game status yet</span>}
                <span className="block text-[11px] text-muted">{[r.reserve ? "" : sinceWords(statusSince(r.trail, r.status)), statusSource(r, reportWeek, reserveWeek)].filter(Boolean).join(" · ")}</span>
              </td>
              <td className="py-1 pr-2">{trailWords(r.trail, r.practice)}</td>
              <td className="py-1 pr-2">{r.injury || "–"}</td>
              <td className="py-1 pr-2 tabular-nums text-right">{share(r.snap)}</td>
              <td className="py-1 tabular-nums text-right">{share(r.opp)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function TeamBlock({ t, reserveWeek }: { t: TeamInjuries; reserveWeek: number | null }) {
  const sure = t.cases.filter((c) => !c.ifSits);
  const maybe = t.cases.filter((c) => c.ifSits);
  const listed = t.rows.filter((r) => r.reserve || r.status === "Out" || r.status === "Doubtful");
  const summary = (
    <>
      {t.team}
      {t.opp ? ` vs ${t.opp}` : ""}
      <span className="font-normal text-muted"> · {kick(t.kickoff)}</span>
    </>
  );
  const hint = sure.length || maybe.length
    ? [sure.length ? `${sure.map((c) => `${c.starter.name} ${statusWord(c.starter.status)}`).join(", ")}` : "", maybe.length ? (maybe.length === 1 ? "1 starter who may sit" : `${maybe.length} starters who may sit`) : ""].filter(Boolean).join("; ")
    : `${listed.length} listed, ${t.rows.length} on the report`;
  return (
    <Fold summary={summary} hint={hint} inset className="mt-2">
      {sure.length > 0 && (
        <>
          <p className="text-xs font-medium uppercase tracking-wider text-muted">Who gains</p>
          {sure.map((c) => <CaseView key={c.starter.key} c={c} />)}
        </>
      )}
      {maybe.length > 0 && (
        <>
          <p className="mt-3 text-xs font-medium uppercase tracking-wider text-muted">If he sits (questionable or missing practice)</p>
          {maybe.map((c) => <CaseView key={c.starter.key} c={c} />)}
        </>
      )}
      {t.context.length > 0 && (
        <ul className="mt-3 space-y-0.5 text-xs text-muted">
          {t.context.map((x) => <li key={x}>{x}</li>)}
        </ul>
      )}
      <p className="mt-3 text-xs font-medium uppercase tracking-wider text-muted">Injury report{t.reportWeek != null ? `, week ${t.reportWeek}` : ""}</p>
      {t.rows.length ? <ReportTable rows={t.rows} reportWeek={t.reportWeek} reserveWeek={reserveWeek} /> : <p className="text-xs text-muted">No one on this team's report yet.</p>}
    </Fold>
  );
}

/** The section on the NFL tab, below "This week's role news". */
export function InjuryNews() {
  const fetchView = useServerFn(loadInjuryView);
  const [view, setView] = useState<InjuryView | null | undefined>(undefined);
  useEffect(() => {
    let alive = true;
    fetchView()
      .then((v) => alive && setView(v ?? null))
      .catch(() => alive && setView(null));
    return () => {
      alive = false;
    };
  }, [fetchView]);
  const teams = view?.teams ?? [];
  const withCases = teams.filter((t) => t.cases.length).length;
  const reportWeek = teams.map((t) => t.reportWeek).filter((w): w is number => w != null);
  const newest = reportWeek.length ? Math.max(...reportWeek) : null;
  const tl = view?.tally;
  return (
    <section id={INJURY_SECTION_ID} className="rounded-xl border border-border bg-surface px-4 py-3">
      <h2 className="text-sm font-medium">Injury news and who gains</h2>
      <p className="text-xs text-muted">
        Everyone on this week's official injury report, team by team, sorted by how much of the offense each player had so far. For every starter listed out, doubtful or on injured reserve (and, separately, "if he sits" for questionable ones), the teammates who stand to gain: their share of snaps and of targets plus carries now, and the estimate with him out, ranked by the expected gain. {INJURY_UNTESTED}
      </p>
      {view && (
        <p className="mt-1 text-xs text-muted">
          Injury report{newest != null ? ` week ${newest}` : ""} from nflverse <ReadAt at={view.coreReadAt} every="6 hours" /> (nflverse posts it once a day, near 2 AM ET); usage through week {view.historyThrough ?? "–"}
          {view.snapWeek != null && view.historyThrough != null && view.snapWeek < view.historyThrough ? ` (snap counts through week ${view.snapWeek})` : ""} <ReadAt at={view.historyReadAt} every="12 hours" />; reserve list{view.reserveWeek != null ? ` week ${view.reserveWeek}` : ""} <ReadAt at={view.reserveReadAt} every="day" />. Headlines are the CBS Sports items the site already stores.
          {view.week != null && newest != null && newest < view.week ? ` This week's report starts with Wednesday's practice; until then last week's final statuses are shown.` : ""}
        </p>
      )}
      {view?.paused && <p className="mt-1 text-xs text-down">GitHub turned a request down, so the site is not asking it again for a day; these are the last figures read.</p>}
      {view === undefined && <p className="mt-2 text-sm text-muted">Reading the injury report…</p>}
      {view === null && <p className="mt-2 text-sm text-muted">The injury report could not be read just now.</p>}
      {view && !teams.length && <p className="mt-2 text-sm text-muted">No games left to play this week, or the NFL desk's figures are not stored yet.</p>}
      {view && teams.length > 0 && (
        <div>
          <p className="mt-2 text-xs text-muted">{withCases} of {teams.length} teams with a game this week have a starter listed.</p>
          {[...teams].sort((a, b) => b.cases.length - a.cases.length || (a.kickoff ?? 0) - (b.kickoff ?? 0)).map((t) => <TeamBlock key={t.team} t={t} reserveWeek={view.reserveWeek ?? null} />)}
        </div>
      )}
      <Fold summary="How the estimate is made" hint="data, rule and its test" className="mt-3" inset>
        <div className="space-y-1 text-xs text-muted">
          <p>Starter: a back, receiver, tight end or quarterback on at least half of his team's snaps in the games he played this season (with no snap record yet, the depth chart's first name; two at receiver).</p>
          <p>Who gains: the next three names after him on the depth chart at his position (one for a quarterback), then the players who usually take that kind of work (receivers and tight ends for a receiver, backs and tight ends for a back, the pass catchers for a quarterback) by their share so far, six at most. Anyone himself out, doubtful or on reserve is left out.</p>
          <p>Now: each teammate's share in this season's games he played beside the starter. With him out: his share in this season's games the starter missed or left early (played under half his usual snaps); with none, last season's for the same two players on this team; with none, the depth-chart rule: the next man takes half of the starter's share, the others share 30% in proportion to what they already get, and 20% goes elsewhere. Games without him are few, so the estimate leans on the rule as if it were two games' worth.</p>
          <p>Shares are of the team's offensive snaps, and of its targets and carries (nflverse's snap counts and weekly player statistics). Depth charts can lag a day or two behind a team's moves.</p>
          <p>
            Being tested: {view?.registerId ?? "2026-12-08-nfl-injury-benefit-forward"}, from this week on. Each case is written down before kickoff and graded on the game: (a) does the teammate ranked first gain more than the depth chart's next man, and (b) is the estimate closer to what happens than "no change"?
            {tl ? ` So far: ${tl.written} written, ${tl.cases} graded case${tl.cases === 1 ? "" : "s"} (${tl.a.n} where the ranking and the depth chart differ, of ${tl.need} needed), ${tl.open} waiting for the game's figures.` : ""}
            {/* tabs11: why most written rows are not graded cases. They are closed on purpose (the starter played, the absence was not new, the team did not play, or a quarterback), not voided. */}
            {tl && (Object.keys(tl.notCases).length > 0 || tl.qb > 0) ? ` Closed on purpose as not a case of the test, so not counted either way: ${[...Object.entries(tl.notCases).sort((x, y) => y[1] - x[1]).map(([why, n]) => `${why} ${n}`), ...(tl.qb ? [`quarterbacks (left out by the rule) ${tl.qb}`] : [])].join(", ")}.` : ""}
          </p>
        </div>
      </Fold>
      <SleeperTrending />
    </section>
  );
}
