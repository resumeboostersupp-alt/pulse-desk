import { Fragment, useEffect, useMemo, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { Line, LineChart, Tooltip, XAxis, YAxis } from "recharts";
import { Fold } from "@/components/ui/fold";
import { AnswerLine } from "@/components/ui/answer-line";
import { nyTime } from "@/lib/feed-freshness";
import { ReadAt } from "@/components/ui/read-at";
import { PROP_INFO } from "@/lib/props";
import { shownGapPts } from "@/lib/desk-figures";
import type { PropBoard } from "@/lib/props.functions";
import { propsResults } from "@/lib/props-results";
import { propsGate } from "@/lib/props-gate-results";
import { gapNote, gapTitle, propsLead } from "@/lib/sig18/props-gap";
import { propsGapResults } from "@/lib/sig18/props-gap-results";
import { propsSportsbookLine } from "@/lib/props-sportsbook-line-results";
import { shownNewsFlag } from "@/lib/bp7/news";
import { loadPropsContextView, type PropsContextPayload } from "@/lib/props-context.functions";
import { AGREE_REGISTER_ID, DEF_WORDS, bookAge, matchupWord, modelLabel, roughWeather, SHARE_FOR, weatherChips, type PlayerContext, type Trend } from "@/lib/props-context";
import { gameFor, rowContext, type BoardRow, type RowContext } from "@/lib/props-rows";
import { ROLE_NEWS_UNTESTED, RoleNewsResearch, roleArrow, roleWhen } from "@/components/nfl-desk";
import { SPEAKER_SHORT, isCoach, paraphrase, type RoleItem } from "@/lib/nfl-role-news";
import { ExchangePauseNote } from "@/components/ui/exchange-pause-note";

// The props page's lead: this week's games, then every player line in one sortable table with its context chips
// (usage trend, matchup rank, weather, injuries) and a player card on tap. Every figure names its source and age;
// a missing one shows "–". The site's own projection is labelled by its register verdict and never shown as a pick.

const UNTESTED = "Untested — shown as context, not used in any score.";
const VERDICT_WORDS: Record<string, string> = { running: "still running", void: "no verdict (voided)", passed: "passed", "did not pass": "did not pass" };

const ok = (x: number | null | undefined): x is number => typeof x === "number" && Number.isFinite(x);
const pct = (x: number | null | undefined) => (ok(x) ? `${Math.round(x * 100)}%` : "–");
const cents = (x: number | null | undefined) => (ok(x) ? `${Math.round(x * 100)}¢` : "–");
const one = (x: number | null | undefined) => (ok(x) ? x.toFixed(1) : "–");
const ord = (x: number | null | undefined) => (ok(x) ? `${x}${x % 100 >= 11 && x % 100 <= 13 ? "th" : ["th", "st", "nd", "rd"][x % 10] ?? "th"}` : "–");
const arrow = (d: Trend["dir"]) => (d === "up" ? "▲" : d === "down" ? "▼" : d === "flat" ? "•" : "");
const arrowTone = (d: Trend["dir"]) => (d === "up" ? "text-up" : d === "down" ? "text-down" : "text-muted");
const kickoffText = (ms: number | string | null | undefined) => {
  const t = typeof ms === "string" ? Date.parse(ms) : ms;
  return ok(t) ? new Date(t).toLocaleString("en-US", { weekday: "short", hour: "numeric", minute: "2-digit" }) : "–";
};

// bp7: news a shown projection cannot know (inactives posted 90 minutes before kickoff; bp7/news.ts).
type Row = BoardRow & { gameKey: string; gameLabel: string; when: string | null; ctx: RowContext; news: { stale: true; why: string } | null };
type SortKey = "player" | "market" | "line" | "price" | "proj" | "gap" | "rank" | "trend";

/** The share that drives the row's stat, as a trend. */
const shareOf = (row: Row): Trend | null => (row.ctx.player ? row.ctx.player[SHARE_FOR[row.stat]] : null);
const trendGap = (t: Trend | null) => (t && ok(t.last3) && ok(t.season) ? t.last3 - t.season : null);

function Spark({ p, stat, width = 76, height = 24, axes = false }: { p: PlayerContext; stat: "tShare" | "cShare"; width?: number; height?: number; axes?: boolean }) {
  const data = p.spark.map((w) => ({ week: `W${w.w}`, share: ok(w[stat]) ? Math.round(w[stat]! * 1000) / 10 : null, snap: ok(w.snap) ? Math.round(w.snap * 1000) / 10 : null, opp: w.opp }));
  if (data.filter((d) => d.share != null || d.snap != null).length < 2) return <span className="text-muted">–</span>;
  return (
    <LineChart width={width} height={height} data={data} margin={axes ? { top: 4, right: 8, bottom: 0, left: -18 } : { top: 2, right: 2, bottom: 2, left: 2 }} aria-label={`${stat === "tShare" ? "Target" : "Carry"} share and snap share, last ${data.length} games`}>
      {axes && <XAxis dataKey="week" tick={{ fontSize: 10 }} stroke="currentColor" />}
      {axes && <YAxis tick={{ fontSize: 10 }} stroke="currentColor" unit="%" domain={[0, 100]} />}
      {axes && <Tooltip formatter={(v: unknown, name: string) => [`${v}%`, name === "share" ? (stat === "tShare" ? "target share" : "carry share") : "snap share"]} labelFormatter={(l, items) => `${l} vs ${(items?.[0]?.payload as { opp?: string } | undefined)?.opp ?? "–"}`} />}
      <Line type="monotone" dataKey="snap" stroke="var(--color-muted, #888)" strokeWidth={1} dot={false} isAnimationActive={false} connectNulls />
      <Line type="monotone" dataKey="share" stroke="var(--color-primary)" strokeWidth={1.5} dot={axes} isAnimationActive={false} connectNulls />
    </LineChart>
  );
}

function TrendCells({ label, t, fmt, title }: { label: string; t: Trend | null | undefined; fmt: (x: number | null) => string; title?: string }) {
  return (
    <tr className="border-t border-border">
      <td className="py-1 pr-3 font-sans text-muted" title={title}>{label}</td>
      <td className="py-1 pr-3 text-right">{t ? fmt(t.last1) : "–"}</td>
      <td className="py-1 pr-3 text-right">{t ? fmt(t.last3) : "–"}</td>
      <td className="py-1 pr-3 text-right">{t ? fmt(t.season) : "–"}</td>
      <td className={`py-1 text-right ${arrowTone(t?.dir ?? null)}`}>{t?.dir ? `${arrow(t.dir)} ${t.dir}` : "–"}</td>
    </tr>
  );
}

function PlayerCard({ row, view }: { row: Row; view: PropsContextPayload["context"] }) {
  const p = row.ctx.player;
  const m = row.ctx.matchup;
  const share = SHARE_FOR[row.stat];
  return (
    <div className="grid grid-cols-1 gap-4 px-4 py-3 lg:grid-cols-2">
      <div className="min-w-0">
        <p className="text-sm font-medium">
          {row.player} <span className="text-muted">{[row.ctx.team, p?.pos].filter(Boolean).join(" · ") || "–"}</span>
        </p>
        {!p ? (
          <p className="mt-1 text-xs text-muted">No nflverse usage record matched this player (name and team) yet.</p>
        ) : (
          <>
            <table className="mt-2 w-full text-left font-mono text-xs">
              <thead className="text-muted">
                <tr>
                  <th className="py-1 pr-3 font-sans font-normal">Usage</th>
                  <th className="py-1 pr-3 text-right font-sans font-normal">Last game</th>
                  <th className="py-1 pr-3 text-right font-sans font-normal">Last 3</th>
                  <th className="py-1 pr-3 text-right font-sans font-normal">Season</th>
                  <th className="py-1 text-right font-sans font-normal">Trend</th>
                </tr>
              </thead>
              <tbody>
                <TrendCells label="Snap share" t={p.snap} fmt={pct} />
                {p.pos !== "QB" && <TrendCells label="Target share" t={p.tShare} fmt={pct} />}
                {p.pos !== "QB" && <TrendCells label="Carry share" t={p.cShare} fmt={pct} />}
                {p.pos !== "QB" && p.pos !== "RB" && <TrendCells label="Air-yard share" t={p.aShare} fmt={pct} />}
                {p.pos !== "QB" && <TrendCells label="aDOT (air yds per target)" t={p.adot} fmt={one} />}
                {p.pos !== "QB" && <TrendCells label="Red-zone touches / game" t={p.rz} fmt={one} title={`Carries plus targets inside the opponent's 20, from this site's box scores${p.rzThrough ? ` through week ${p.rzThrough}` : ""}`} />}
                {p.pos === "QB" && <TrendCells label="Pass attempts / game" t={p.att} fmt={one} />}
                {p.pos === "QB" && <TrendCells label="Rush attempts / game" t={p.qbRush} fmt={one} title="nflverse counts scrambles with designed runs; they are not split here" />}
              </tbody>
            </table>
            <div className="mt-2 text-primary">
              <Spark p={p} stat={share === "tShare" ? "tShare" : "cShare"} width={300} height={110} axes />
            </div>
            <p className="text-xs text-muted">
              Blue: {share === "tShare" ? "target" : "carry"} share; grey: snap share; last {p.spark.length} games. ▲/▼ when the last three are at least 10% and a few points away from the season. {p.games} games this season.
            </p>
          </>
        )}
      </div>
      <div className="min-w-0 space-y-2 text-xs">
        <div>
          <p className="text-sm font-medium">Matchup: {row.ctx.opp ?? "–"} against {p?.pos ?? "his position"}</p>
          {m ? (
            <p className="text-muted">
              {DEF_WORDS[m.stat]} given up per game: <span className="font-mono text-fg">{one(m.perGame)}</span> this season ({ord(m.rank)} most of {m.teams}), <span className="font-mono text-fg">{one(m.last4)}</span> over its last 4; {ok(m.ratio) ? `${m.ratio.toFixed(2)}× the league average` : "league ratio –"}. Touchdowns to the position: {one(m.tdPerGame)} a game ({ord(m.tdRank)}). {m.games} games.
            </p>
          ) : (
            <p className="text-muted">– No defence figures for this matchup.</p>
          )}
          {view?.defence && row.ctx.opp && p?.pos === "QB" && <p className="text-muted">Passing yards allowed to quarterbacks: {one(view.defence[row.ctx.opp]?.QB?.season.passYds)} a game ({ord(view.defence[row.ctx.opp]?.QB?.rank.passYds)}).</p>}
        </div>
        <div>
          <p className="text-sm font-medium">Injuries</p>
          <p className="text-muted">
            His status: {p?.status ? `${p.status}${p.injury ? ` (${p.injury})` : ""}` : "not on the latest report"}. Teammates out or doubtful: {row.ctx.outMates.length ? row.ctx.outMates.join(", ") : "none listed"}.
          </p>
          {row.ctx.game && row.ctx.team && row.ctx.game.qb[row.ctx.team] && (
            <p className="text-muted">
              Quarterback: {row.ctx.game.qb[row.ctx.team].name ?? "–"}
              {row.ctx.game.qb[row.ctx.team].status ? ` (${row.ctx.game.qb[row.ctx.team].status})` : ""}
              {row.ctx.game.qb[row.ctx.team].note ? `. ${row.ctx.game.qb[row.ctx.team].note}` : ""}
            </p>
          )}
        </div>
        {row.ctx.role && (
          <div>
            <p className="text-sm font-medium">Role news</p>
            <RoleNote it={row.ctx.role} />
            {p && (
              <p className="text-muted">
                His usage so far, to set beside it: snap share {pct(p.snap.last1)} last game, {pct(p.snap.last3)} over the last 3, {pct(p.snap.season)} this season{p.pos !== "QB" ? `; target share ${pct(p.tShare.last3)} over the last 3, ${pct(p.tShare.season)} this season` : ""}.
              </p>
            )}
          </div>
        )}
        <div>
          <p className="text-sm font-medium">Kickoff weather</p>
          <p className="text-muted">
            {row.ctx.weather.length ? row.ctx.weather.join(" · ") : "–"}
            {row.ctx.game ? ` at ${row.ctx.game.stadium || "–"}` : ""}
          </p>
        </div>
        <p className="text-muted">{UNTESTED}</p>
      </div>
    </div>
  );
}

function RoleNote({ it }: { it: RoleItem }) {
  const a = roleArrow(it);
  return (
    <p className="text-muted">
      <span className={a.tone === "up" ? "text-up" : a.tone === "down" ? "text-down" : ""}>{a.mark} {a.word}</span>, said by {SPEAKER_SHORT[it.speaker]}{isCoach(it.speaker) ? "" : it.speaker === "reporter" ? " (not a coach)" : ""}, <span suppressHydrationWarning>{roleWhen(it.published)}</span>. {paraphrase(it)}{" "}
      <a href={it.url} target="_blank" rel="noopener noreferrer" className="text-primary underline-offset-2 hover:underline" onClick={(e) => e.stopPropagation()}>{it.outlet}: {it.title}</a>
    </p>
  );
}

function RoleChip({ it }: { it: RoleItem }) {
  const a = roleArrow(it);
  return (
    <a
      href={it.url}
      target="_blank"
      rel="noopener noreferrer"
      onClick={(e) => e.stopPropagation()}
      title={`${it.title} (${it.outlet}). ${paraphrase(it)} Context only, untested.`}
      className={`inline-flex items-center whitespace-nowrap rounded-full border px-2 py-0.5 font-sans text-[11px] ${a.tone === "up" ? "border-up/40 text-up" : a.tone === "down" ? "border-down/40 text-down" : "border-border text-muted"}`}
    >
      Role news: {a.mark} {a.word} · {SPEAKER_SHORT[it.speaker]} · <span suppressHydrationWarning>{roleWhen(it.published)}</span>
    </a>
  );
}

function Chip({ children, tone = "muted", title }: { children: React.ReactNode; tone?: "muted" | "up" | "down" | "warn"; title?: string }) {
  const cls = tone === "up" ? "border-up/40 text-up" : tone === "down" ? "border-down/40 text-down" : tone === "warn" ? "border-down/40 text-fg" : "border-border text-muted";
  return (
    <span title={title} className={`inline-flex items-center whitespace-nowrap rounded-full border px-2 py-0.5 font-sans text-[11px] ${cls}`}>
      {children}
    </span>
  );
}

/** This week's NFL games and every player line with its context. Takes the board the desk already read. */
export function PropsWeek({ board }: { board: PropBoard | null }) {
  const fetchContext = useServerFn(loadPropsContextView);
  const [payload, setPayload] = useState<PropsContextPayload | null | undefined>(undefined);
  const [attempt, setAttempt] = useState(0);
  const [stat, setStat] = useState<string>("all");
  // backlog (from tabs1-review:124): find one player, or one team's players, without scrolling every line.
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<{ key: SortKey; desc: boolean }>({ key: "rank", desc: false });
  const [open, setOpen] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    fetchContext()
      .then((v) => live && setPayload(v ?? null))
      .catch(() => live && setPayload(null));
    return () => {
      live = false;
    };
  }, [fetchContext, attempt]);
  // A game that kicks off while the page is open leaves the list: no in-game price is shown as a pre-game one.
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(t);
  }, []);
  const liveGames = useMemo(() => (board?.games ?? []).filter((g) => !g.when || !Number.isFinite(Date.parse(g.when)) || Date.parse(g.when) > now), [board, now]);
  const view = payload?.context ?? null;
  const label = modelLabel(propsResults.headToHead, propsGate.verdict);

  const rows: Row[] = useMemo(
    () =>
      liveGames.flatMap((g) =>
        g.rows.map((r) => ({ ...r, gameKey: g.key, gameLabel: g.label, when: g.when, ctx: rowContext(r, g, view), news: shownNewsFlag(g.when, now) })),
      ),
    [liveGames, view, now],
  );
  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = rows.filter((r) => (stat === "all" || r.stat === stat) && (!q || r.player.toLowerCase().includes(q) || (r.ctx.team ?? "").toLowerCase() === q || r.gameLabel.toLowerCase().includes(q)));
    const val = (r: Row): number | string | null => {
      switch (sort.key) {
        case "player": return r.player;
        case "market": return r.stat;
        case "line": return r.threshold;
        case "price": return r.crowd;
        case "proj": return r.ours;
        case "gap": return r.ours == null ? null : Math.abs(r.ours - r.crowd);
        case "rank": return r.ctx.matchup?.rank ?? null;
        case "trend": return trendGap(shareOf(r));
      }
    };
    return [...list].sort((a, b) => {
      const x = val(a);
      const y = val(b);
      if (x == null && y == null) return a.player.localeCompare(b.player);
      if (x == null) return 1;
      if (y == null) return -1;
      const c = typeof x === "string" ? x.localeCompare(String(y)) : x - (y as number);
      return (sort.desc ? -c : c) || a.player.localeCompare(b.player);
    });
  }, [rows, stat, sort, query]);
  const stats = [...new Set(rows.map((r) => r.stat))];
  // The Book column is shown only when the collector stored at least one sportsbook line at a listed number (tabs
  // upgrade 2026-12-07: a column of dashes said nothing).
  const hasBook = rows.some((r) => !!r.ctx.book);
  // Biggest usage changes: last three games against the season, in share points, largest either way first. A fact
  // about past games, not a projection; one line per player (his first listed stat).
  const usageMoves = (() => {
    const seen = new Set<string>();
    return rows
      .map((r) => ({ r, gap: trendGap(shareOf(r)) }))
      .filter((x): x is { r: Row; gap: number } => ok(x.gap))
      .sort((a, b) => Math.abs(b.gap) - Math.abs(a.gap) || a.r.player.localeCompare(b.r.player))
      .filter((x) => (seen.has(x.r.player) ? false : (seen.add(x.r.player), true)))
      .slice(0, 5);
  })();
  const agreeing = rows.filter((r) => r.ctx.side).length;
  const head = (key: SortKey, text: string, title?: string, right = true) => (
    <th className={`px-2 py-2 font-medium ${right ? "text-right" : ""}`} title={title} aria-sort={sort.key === key ? (sort.desc ? "descending" : "ascending") : "none"}>
      <button type="button" className="inline-flex min-h-8 items-center gap-1 uppercase tracking-wider hover:text-fg" onClick={() => setSort((s) => ({ key, desc: s.key === key ? !s.desc : key === "gap" || key === "trend" || key === "price" }))}>
        {text}
        <span aria-hidden="true">{sort.key === key ? (sort.desc ? "↓" : "↑") : ""}</span>
      </button>
    </th>
  );

  const games = liveGames.map((g) => {
    const ctx = gameFor(g.label, view?.games);
    return { g, ctx, chips: ctx ? weatherChips(ctx.roof, ctx.weather) : [] };
  });

  return (
    <div className="space-y-4">
      <section data-page-header="" className="pb-2">
        <h1 className="text-2xl font-semibold leading-tight tracking-tight">
          NFL props <span className="font-normal text-muted">· this week</span>
        </h1>
        <p className="mt-1 max-w-3xl text-base text-fg">This week's games and every player line, with who is getting the ball and against whom</p>
        <p className="mt-1 max-w-3xl text-sm text-muted">
          The exchange's price on each player's line nearest even money, beside his usage lately, the opponent's defense against his position, kickoff weather and injuries. No line here is a pick.
        </p>
        <AnswerLine
          className="mt-3"
          trust="no edge"
          sentence={propsLead(propsGapResults)}
          source="Kalshi player lines; usage from nflverse"
          asOf={board?.readAt ? nyTime(Date.parse(board.readAt)) : null}
          extra={
            usageMoves.length ? (
              <>
                <span className="font-medium text-fg">Biggest usage changes, last 3 games against the season</span>
                {view?.usageReadAt ? ` (nflverse, read ${nyTime(Date.parse(view.usageReadAt))}${view.usageWeek ? `, through week ${view.usageWeek}` : ""})` : ""}:{" "}
                {usageMoves.map(({ r, gap }, i) => (
                  <span key={`${r.player}-${r.stat}`}>
                    {i ? "; " : ""}
                    {r.player} ({r.ctx.team ?? "–"}) {SHARE_FOR[r.stat] === "tShare" ? "target" : "carry"} share {pct(shareOf(r)?.last3)} against {pct(shareOf(r)?.season)} ({gap > 0 ? "+" : "−"}{Math.abs(Math.round(gap * 100))} pts)
                  </span>
                ))}
                . Context only: usage and matchup together are being recorded forward, untested.
              </>
            ) : payload === undefined || !board ? (
              // tabs25: the usage line (five players) landed under the answer and moved the tables 104 px; its place is kept.
              <span aria-hidden="true" className="block min-h-[12.5rem] sm:min-h-[6.25rem]" data-usage-hold="" />
            ) : null
          }
        />
        <Fold summary="The four props tests" hint="what each found, in plain words" className="mt-3" inset>
        <ul className="space-y-1 text-sm">
          <li>
            <span className="font-medium">Site projection: {label.short}.</span> <span className="text-muted">{label.long}</span>
          </li>
          <li>
            <span className="font-medium">Sportsbook line against the exchange (2026-12-02-props-sportsbook-line): {VERDICT_WORDS[propsSportsbookLine.verdict] ?? propsSportsbookLine.verdict}.</span> <span className="text-muted">{propsSportsbookLine.headline}</span>
          </li>
          <li>
            <span className="font-medium">Fuller player model (2026-12-02-props-model-gate): {VERDICT_WORDS[propsGate.verdict] ?? propsGate.verdict}.</span> <span className="text-muted">{propsGate.headline}</span>
          </li>
          <li>
            <span className="font-medium">Usage and matchup together ({AGREE_REGISTER_ID}): being recorded from week 14.</span>{" "}
            <span className="text-muted">
              {payload?.agree ? `${payload.agree.units.toLocaleString("en-US")} lines written so far, ${payload.agree.agree.toLocaleString("en-US")} where the two agree, ${payload.agree.graded.toLocaleString("en-US")} settled.` : "Counts –."} Nothing is judged until 400 agreeing lines have settled.
            </span>
          </li>
        </ul>
        </Fold>
        <p className="mt-3 text-xs text-muted">
          Prices from Kalshi {board?.readAt ? <ReadAt at={board.readAt} every="10 min" /> : "–"}. Usage and defenses from nflverse {view?.usageReadAt ? <ReadAt at={view.usageReadAt} every="12 hours" /> : "–"}
          {view?.usageWeek ? ` (through week ${view.usageWeek}${view.snapWeek && view.snapWeek !== view.usageWeek ? `; snap counts through week ${view.snapWeek}` : ""})` : ""}. Red-zone touches from this site's box scores{view?.boxThroughWeek ? ` through week ${view.boxThroughWeek}` : " –"}. Schedule and injuries from nflverse {view?.coreReadAt ? <ReadAt at={view.coreReadAt} every="6 hours" /> : "–"}. Kickoff weather from Open-Meteo {view?.weatherReadAt ? <ReadAt at={view.weatherReadAt} every="3 hours" /> : "–"}. Sportsbook lines only where the props-book collector stored one ({view ? view.book.length : "–"} upcoming).
        </p>
        {view?.notes.map((n) => (
          <p key={n} className="mt-1 text-xs text-down">{n}</p>
        ))}
        {payload === null && (
          <p className="mt-2 text-sm text-muted">
            The context could not be read just now; prices are still shown.{" "}
            <button type="button" onClick={() => setAttempt((n) => n + 1)} className="ml-1 inline-flex min-h-11 items-center rounded-md border border-border px-3 text-primary hover:bg-surface-2">Try again</button>
          </p>
        )}
      </section>

      {!board && <p className="min-h-[100dvh] text-sm text-muted">Loading open prop contracts…</p>}
      {board && !board.games.length && (
        <>
          <p className="text-sm text-muted">No game that has yet to kick off has prop contracts with a tight quote right now.</p>
          <ExchangePauseNote className="mt-1" />
        </>
      )}

      {games.length > 0 && (
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 xl:grid-cols-4">
          {games.map(({ g, ctx, chips }) => {
            const outCount = ctx ? ctx.out.filter((i) => ["QB", "RB", "WR", "TE"].includes(i.pos)).length : 0;
            return (
              <div key={g.key} className="rounded-xl border border-border bg-surface px-3 py-2">
                <p className="text-sm font-medium">{g.label}</p>
                <p className="font-mono text-xs text-muted" suppressHydrationWarning>{g.when ? kickoffText(g.when) : g.day} · {g.rows.length} lines</p>
                <div className="mt-1 flex flex-wrap gap-1">
                  <Chip tone={ctx && roughWeather(ctx.weather) ? "warn" : "muted"} title={ctx && roughWeather(ctx.weather) ? "Wind 15 mph or more, or a 50% or higher chance of rain or snow" : undefined}>{chips.length ? chips.join(" · ") : "Weather –"}</Chip>
                  {outCount > 0 && <Chip tone="down" title={ctx!.out.filter((i) => ["QB", "RB", "WR", "TE"].includes(i.pos)).map((i) => `${i.name} (${i.team} ${i.pos}, ${i.status.toLowerCase()})`).join(", ")}>{outCount} skill player{outCount > 1 ? "s" : ""} out/doubtful</Chip>}
                  {ctx && Object.entries(ctx.qb).map(([team, q]) => (q.status ? <Chip key={team} tone="down">{team} QB {q.name ?? "–"}: {q.status}</Chip> : null))}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {rows.length > 0 && (
        <section className="rounded-xl border border-border bg-surface">
          <div className="flex flex-wrap items-center gap-1.5 border-b border-border px-4 py-3" role="group" aria-label="Filter by stat">
            <button type="button" onClick={() => setStat("all")} aria-pressed={stat === "all"} className={`min-h-9 shrink-0 rounded-full border px-3 text-xs ${stat === "all" ? "border-primary text-primary" : "border-border text-muted"}`}>Every stat</button>
            {stats.map((id) => (
              <button key={id} type="button" onClick={() => setStat(id)} aria-pressed={stat === id} className={`min-h-9 shrink-0 rounded-full border px-3 text-xs ${stat === id ? "border-primary text-primary" : "border-border text-muted"}`}>{PROP_INFO[id].label}</button>
            ))}
            <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Find a player or team" aria-label="Find a player or team" className="min-h-9 w-44 rounded-md border border-border bg-bg px-2 text-xs text-fg" />
            <span className="ml-auto text-xs text-muted">{shown.length} {shown.length === 1 ? "line" : "lines"}{query.trim() ? ` matching “${query.trim()}”` : ""} · {agreeing} where usage and matchup agree · tap a row for the player card</span>
          </div>
          <div className="max-h-[42rem] overflow-auto">
            <table className="w-full min-w-[980px] text-left text-sm">
              <thead className="sticky top-0 z-10 bg-surface text-xs text-muted">
                <tr className="border-b border-border">
                  {head("player", "Player", undefined, false)}
                  {head("market", "Market", undefined, false)}
                  {head("line", "Line")}
                  {head("price", "Kalshi", "The middle of the exchange's buy and sell prices for reaching the line, in cents")}
                  {head("proj", "Projection", `The site's season-history model, recalibrated. ${label.short}: never a pick.`)}
                  {head("gap", "Gap", gapTitle(propsGapResults))}
                  {hasBook && <th className="px-2 py-2 text-right font-medium uppercase tracking-wider" title="The sportsbook's over chance with its margin removed, where the props-book collector stored a line at exactly this number">Book</th>}
                  {head("rank", "Matchup", "The opponent's rank in this stat given up to the player's position, per game this season; 1st = gave up the most")}
                  {head("trend", "Usage trend", "Target share (carry share for rushing) over the last 3 games against the season")}
                  <th className="px-2 py-2 font-medium uppercase tracking-wider">Context</th>
                </tr>
              </thead>
              <tbody className="font-mono text-xs">
                {shown.map((r, ri) => {
                  const share = shareOf(r);
                  const m = r.ctx.matchup;
                  const word = matchupWord(m?.rank ?? null, m?.teams ?? 0);
                  const id = `${r.gameKey}|${r.ticker}`;
                  const isOpen = open === id;
                  const status = r.ctx.player?.status;
                  return (
                    <Fragment key={id}>
                      <tr className={`cursor-pointer border-t border-border align-top hover:bg-surface-2 ${isOpen ? "bg-surface-2" : ""}`} onClick={() => setOpen(isOpen ? null : id)} aria-expanded={isOpen} tabIndex={ri === 0 ? 0 : -1}>
                        <td className="px-2 py-2 font-sans">
                          <span className="font-medium">{r.player}</span>
                          <span className="block text-[11px] text-muted">{[r.ctx.team, r.ctx.player?.pos].filter(Boolean).join(" · ") || "–"} · {r.gameLabel} · <span suppressHydrationWarning>{kickoffText(r.when)}</span></span>
                        </td>
                        <td className="px-2 py-2 font-sans">{PROP_INFO[r.stat].label}</td>
                        <td className="px-2 py-2 text-right">{r.threshold}+</td>
                        <td className="px-2 py-2 text-right text-primary">{cents(r.crowd)}</td>
                        <td className="px-2 py-2 text-right text-muted" title={label.long}>{r.ours == null ? "–" : pct(r.ours)}<span className="block font-sans text-[10px]">{label.short}</span>{r.news && r.ours != null && <span className="block font-sans text-[10px] text-down" title={r.news.why}>inactives not read</span>}</td>
                        <td className="px-2 py-2 text-right text-muted">{r.ours == null ? "–" : shownGapPts(r.ours, r.crowd)}{gapNote(propsGapResults, r.ours, r.crowd) && <span className="block font-sans text-[10px]" data-gap-note="">{gapNote(propsGapResults, r.ours, r.crowd)}</span>}</td>
                        {hasBook && <td className="px-2 py-2 text-right text-muted" title={r.ctx.book ? `Line ${r.ctx.book.line ?? "–"}, over ${r.ctx.book.over ?? "–"}, under ${r.ctx.book.under ?? "–"}${r.ctx.book.at ? `, read ${nyTime(Date.parse(r.ctx.book.at))}` : ""}` : "No stored sportsbook line at this number"}>{r.ctx.book ? (
                          <>
                            {pct(r.ctx.book.book)}
                            {bookAge(r.ctx.book.at, Date.now()) && <span className="block font-sans text-[10px] text-down" suppressHydrationWarning>{bookAge(r.ctx.book.at, Date.now())}</span>}
                          </>
                        ) : <span className="text-xs">no line</span>}</td>}
                        <td className="px-2 py-2 text-right">
                          {m ? (
                            <>
                              <span className={word === "soft" ? "text-up" : word === "tough" ? "text-down" : ""}>{ord(m.rank)}</span>
                              <span className="block text-[10px] text-muted">{one(m.perGame)} {DEF_WORDS[m.stat]} · {ok(m.ratio) ? `${m.ratio.toFixed(2)}×` : "–"}</span>
                            </>
                          ) : (
                            "–"
                          )}
                        </td>
                        <td className="px-2 py-2 text-right">
                          <div className="flex items-center justify-end gap-2">
                            {r.ctx.player ? (
                              <span className="text-primary">
                                <Spark p={r.ctx.player} stat={SHARE_FOR[r.stat] === "tShare" ? "tShare" : "cShare"} />
                              </span>
                            ) : null}
                            <span>
                              <span className={arrowTone(share?.dir ?? null)}>{arrow(share?.dir ?? null)}</span> {pct(share?.last3)}
                              <span className="block text-[10px] text-muted">season {pct(share?.season)}</span>
                            </span>
                          </div>
                        </td>
                        <td className="px-2 py-2">
                          <div className="flex max-w-[16rem] flex-wrap gap-1">
                            {r.ctx.weather.length > 0 && <Chip tone={r.ctx.game && roughWeather(r.ctx.game.weather) ? "warn" : "muted"}>{r.ctx.weather[0]}</Chip>}
                            {status && <Chip tone="down" title={r.ctx.player?.injury ?? undefined}>{status}</Chip>}
                            {r.ctx.outMates.length > 0 && <Chip title={r.ctx.outMates.join(", ")}>{r.ctx.outMates.length} teammate{r.ctx.outMates.length > 1 ? "s" : ""} out</Chip>}
                            {r.ctx.role && <RoleChip it={r.ctx.role} />}
                            {r.ctx.side && <Chip tone={r.ctx.side === "up" ? "up" : "down"} title={`Untested, being recorded (${AGREE_REGISTER_ID})`}>Usage and matchup agree ({r.ctx.side})</Chip>}
                          </div>
                        </td>
                      </tr>
                      {isOpen && (
                        <tr className="border-t border-border bg-bg">
                          <td colSpan={hasBook ? 10 : 9} className="p-0 font-sans">
                            <PlayerCard row={r} view={view} />
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
          <p className="border-t border-border px-4 py-2 text-xs text-muted">{UNTESTED} Usage, matchup, weather and injury figures are facts about past games or a named forecast. {rows.some((r) => r.ctx.role) ? ROLE_NEWS_UNTESTED : ""}</p>
        </section>
      )}

      <Fold summary="Research behind this tab" hint="role news: the claim rules' accuracy, the history test, the forward record" className="rounded-xl border border-border bg-surface">
        <RoleNewsResearch />
      </Fold>

      <Fold summary="How this page works" hint="sources, definitions and what is being tested" inset>
        <div className="space-y-2 px-4 pb-3 text-sm text-muted">
          <p>
            Lines: for each player the exchange's contract priced nearest even money, only for games that have not kicked off and only where the buy and sell prices are within 10 cents. "Kalshi" is the middle of the two prices. "Projection" is this site's model from the player's own games this season, corrected for being too sure of itself; it does not know about injuries, weather or the opponent, and it scored worse than the exchange's price on {propsResults.headToHead.n} settled lines, so it is context only. "Book" is a sportsbook's over chance with its margin removed, only where the props-book collector stored a line at exactly that number for a game still to come.
          </p>
          <p>
            Usage: from nflverse's weekly player statistics and snap counts. A share is the player's targets (carries, air yards) over his team's in that game; "last 3" is the mean of his last three games' shares, "season" his total over his team's in the games he played. ▲ or ▼ when the last three are at least 10% and 3 points (snaps 5 points) away from the season. Red-zone touches are carries plus targets inside the opponent's 20 from this site's box scores, which can trail nflverse by a week. Quarterback rush attempts include scrambles; nflverse does not split them from designed runs.
          </p>
          <p>
            Matchup: what the opponent's defense has given up per game to the player's position (by nflverse's position), from the same weekly file: the offense's rows for each week it played that defense. Rank 1st is the defense that gave up the most; "last 4" is its last four games; the ratio is its figure over the league's average per game. Weather: Open-Meteo's forecast for the kickoff hour at outdoor stadiums (the NFL desk's reader, refreshed at most every 3 hours, within 7 days of kickoff); fixed or closed roofs say "Indoors". Injuries: nflverse's injury report, latest week.
          </p>
          <p>
            Being tested ({AGREE_REGISTER_ID}, registered before any outcome was seen): from week 14, every line is written down at least an hour before kickoff, and where the usage trend and the matchup rank point the same way (share up and a defense in the top ten for giving up that stat, or share down and a bottom-ten defense) the exchange's price nudged a little toward that side is scored against the price itself. The chip "Usage and matchup agree" marks those lines; it is not a pick. With 400 lines the test can only see an edge of about 10 points.
          </p>
        </div>
      </Fold>
    </div>
  );
}
