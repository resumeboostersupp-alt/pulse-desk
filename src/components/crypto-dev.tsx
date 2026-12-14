import { fmtSigned } from "@/components/ui/format";
import { Fragment, useEffect, useMemo, useState, type ReactNode } from "react";
import { WideTable } from "@/components/ui/wide-table";
import { Boxed } from "@/components/ui/page-views";
import { useServerFn } from "@tanstack/react-start";
import { Fold } from "@/components/ui/fold";
import { StaleBanner } from "@/components/ui/stale-banner";
import { loadCoinDevView, loadCryptoDevView, loadCryptoGlanceView, type CoinDevRow, type CoinDevView, type CryptoDevView, type CryptoGlance } from "@/lib/crypto-dev.functions";
import { CRYPTO_PROJECTS, SECTORS, sectorHeat, type HeatInput, type Sector } from "@/lib/crypto-repos";
import { npmGapWords, type PlainVerdict } from "@/lib/crypto-dev";
import { DevAdoptionBlocks } from "@/components/sources3-panels";
import { phoneColClass } from "@/lib/tabs2-b";

// Developer and community activity per coin, the whole-market glance and the sector heatmap (crypto round 2,
// 2026-12-07). Every card leads with the plain answer to "is the price going up or down?" and how far to trust it,
// read from the registered tests' own results; then the facts, each with its source and the time it was read.

const DASH = "–";
const ok = (v: number | null | undefined): v is number => typeof v === "number" && Number.isFinite(v);
const int = (v: number | null | undefined) => (ok(v) ? Math.round(v).toLocaleString("en-US") : DASH);
const big = (v: number | null | undefined) => (!ok(v) ? DASH : v >= 1e12 ? `$${(v / 1e12).toFixed(2)}T` : v >= 1e9 ? `$${(v / 1e9).toFixed(1)}B` : v >= 1e6 ? `$${(v / 1e6).toFixed(1)}M` : `$${Math.round(v).toLocaleString("en-US")}`);
const count = (v: number | null | undefined) => (!ok(v) ? DASH : v >= 1e6 ? `${(v / 1e6).toFixed(1)}M` : v >= 1e4 ? `${Math.round(v / 1e3)}k` : Math.round(v).toLocaleString("en-US"));
const signedPct = (v: number | null | undefined, d = 0) => (ok(v) ? fmtSigned(v * 100, d, "%") : DASH);
const tone = (v: number | null | undefined) => (!ok(v) || v === 0 ? "" : v > 0 ? "text-up" : "text-down");
const when = (iso: string | null | undefined) => {
  if (!iso) return DASH;
  const t = Date.parse(iso);
  return Number.isFinite(t) ? new Date(t).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZone: "America/New_York" }) + " ET" : DASH;
};
const dayOnly = (iso: string | null | undefined) => {
  const t = iso ? Date.parse(iso) : NaN;
  return Number.isFinite(t) ? new Date(t).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" }) : DASH;
};

/** The verdict line every card opens with: the answer, then how far to trust it. */
export function PlainAnswer({ plain }: { plain: PlainVerdict | { lead: string; trust: string; tone: string } }) {
  const chip = plain.tone === "pass" ? "border-up text-up" : plain.tone === "fail" ? "border-down text-down" : "border-border text-muted";
  return (
    <div className="rounded-lg border border-border bg-bg px-3 py-2">
      <p className="text-sm">
        <span className={`mr-2 inline-block rounded-full border px-2 py-0.5 text-xs ${chip}`}>{plain.trust}</span>
        {plain.lead}
      </p>
    </div>
  );
}

function Spark({ xs }: { xs: number[] }) {
  if (xs.length < 2) return null;
  const max = Math.max(1, ...xs);
  const w = 72, h = 18, step = w / (xs.length - 1);
  const pts = xs.map((x, i) => `${(i * step).toFixed(1)},${(h - (x / max) * h).toFixed(1)}`).join(" ");
  const split = (xs.length - 12) * step;
  return (
    <svg width={w} height={h} className="inline-block align-middle" aria-hidden="true">
      {xs.length > 12 && <line x1={split} x2={split} y1={0} y2={h} stroke="currentColor" strokeOpacity={0.2} />}
      <polyline points={pts} fill="none" stroke="currentColor" strokeWidth={1.2} />
    </svg>
  );
}

function useLoad<T>(fn: () => Promise<T | null>, deps: unknown[] = []): T | null | undefined {
  const [v, setV] = useState<T | null | undefined>(undefined);
  useEffect(() => {
    let alive = true;
    fn().then((x) => alive && setV(x ?? null)).catch(() => alive && setV(null));
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  return v;
}

// ------------------------------------------------------------------ the Crypto tab's table

type Col = { id: string; label: string; hover: string; get: (r: CoinDevRow) => number | string | null; show: (r: CoinDevRow) => ReactNode; numeric?: boolean };

const COLS: Col[] = [
  { id: "sector", label: "Group", hover: "The kind of project, from the site's reviewed table (Layer 1 chains, Layer 2 networks, DeFi, memecoins, AI and so on).", get: (r) => r.sector, show: (r) => r.sector },
  { id: "score", label: "Coding activity", hover: "How busy the project's public code is, 0 (least) to 100 (most) against the other coins here. Built from commits and people coding in 12 weeks, pull requests merged and issues closed in 30 days, and recent releases. A fact about the code, not about the price.", get: (r) => r.score, show: (r) => (ok(r.score) ? <span className="font-mono">{r.score}</span> : DASH), numeric: true },
  { id: "trend", label: "Coding trend", hover: "Commits in the last 12 weeks (84 days) against the 12 weeks before, counted from GitHub's commit list. 'Jumped' means up by half or more from at least 12, the rule the registered test used (the test itself read GitHub's weekly counter). The small chart is GitHub's weekly counter over 24 weeks, the line marking where the last 12 begin; it is left out where that counter disagrees with the count, as it does for some large repositories.", get: (r) => r.trend, show: (r) => (r.commits12 == null ? DASH : <span className="whitespace-nowrap"><span className={`font-mono ${tone(r.trend)}`}>{signedPct(r.trend)}</span> <Spark xs={r.weekly} />{r.rising ? <span className="ml-1 rounded bg-bg px-1 text-[11px] text-muted">jumped</span> : null}</span>), numeric: true },
  { id: "commits", label: "Commits, 12 weeks", hover: "Commits on each listed repository's main branch in the last 84 days, counted one by one from GitHub's commit list (the number GitHub's own site shows), added up across the repositories listed for the coin (see its note). A + means more than 2,000 in one repository, so the figure is a floor.", get: (r) => r.commits12, show: (r) => <span className="font-mono">{int(r.commits12)}{r.peopleFloor ? "+" : ""}</span>, numeric: true },
  { id: "people", label: "People coding", hover: "Different people who made at least one of those commits in the last 84 days, each GitHub account counted once across the coin's repositories; automated accounts (bots) left out.", get: (r) => r.contributors12, show: (r) => <span className="font-mono">{int(r.contributors12)}{r.peopleFloor ? "+" : ""}</span>, numeric: true },
  { id: "perperson", label: "Commits per person", hover: "Commits in 12 weeks divided by the people who made them: a few very busy people, or many making small changes.", get: (r) => (ok(r.commits12) && ok(r.contributors12) && r.contributors12 > 0 ? r.commits12 / r.contributors12 : null), show: (r) => (ok(r.commits12) && ok(r.contributors12) && r.contributors12 > 0 ? <span className="font-mono">{(r.commits12 / r.contributors12).toFixed(1)}</span> : DASH), numeric: true },
  { id: "top3", label: "Top 3 people's share", hover: "Share of the 12 weeks' commits made by the project's three most active people. High means the work rests on a few people (if they leave, it slows); low means it is spread across a team.", get: (r) => r.top3Share, show: (r) => (ok(r.top3Share) ? <span className={`font-mono ${r.top3Share >= 0.8 ? "text-down" : ""}`} title={r.top3Share >= 0.8 ? "Most of the work rests on three people" : undefined}>{Math.round(r.top3Share * 100)}%</span> : DASH), numeric: true },
  { id: "work", label: "Work done, 30 days", hover: "Pull requests merged plus issues closed in the last 30 days, across the project's listed repositories.", get: (r) => (ok(r.prsMerged30) || ok(r.issuesClosed30) ? (r.prsMerged30 ?? 0) + (r.issuesClosed30 ?? 0) : null), show: (r) => (ok(r.prsMerged30) || ok(r.issuesClosed30) ? <span className="font-mono" title={`${int(r.prsMerged30)} pull requests merged, ${int(r.issuesClosed30)} issues closed; ${int(r.prsOpened30)} and ${int(r.issuesOpened30)} opened`}>{int((r.prsMerged30 ?? 0) + (r.issuesClosed30 ?? 0))}</span> : DASH), numeric: true },
  { id: "prs", label: "Pull requests, 30 days", hover: "Proposed code changes in the last 30 days: how many were opened, and how many were accepted (merged) into the project, across its listed repositories.", get: (r) => r.prsOpened30, show: (r) => (ok(r.prsOpened30) || ok(r.prsMerged30) ? <span className="whitespace-nowrap font-mono" title={`${int(r.prsOpened30)} opened, ${int(r.prsMerged30)} merged`}>{int(r.prsOpened30)} <span className="text-muted">opened</span> · {int(r.prsMerged30)} <span className="text-muted">merged</span></span> : DASH), numeric: true },
  { id: "issues", label: "Issues, 30 days", hover: "Problems and requests filed by users and developers in the last 30 days, and how many were closed, across the project's listed repositories. Many new issues is a sign of use as much as of trouble.", get: (r) => r.issuesOpened30, show: (r) => (ok(r.issuesOpened30) || ok(r.issuesClosed30) ? <span className="whitespace-nowrap font-mono" title={`${int(r.issuesOpened30)} opened, ${int(r.issuesClosed30)} closed`}>{int(r.issuesOpened30)} <span className="text-muted">new</span> · {int(r.issuesClosed30)} <span className="text-muted">closed</span></span> : DASH), numeric: true },
  { id: "push", label: "Last code change", hover: "The last time anything was pushed to any of the coin's listed repositories (GitHub's pushed_at; any branch).", get: (r) => r.lastPush, show: (r) => (r.lastPush ? <span className="whitespace-nowrap text-xs">{dayOnly(r.lastPush)}</span> : DASH) },
  { id: "stars", label: "Developer following", hover: "Stars on the project's GitHub repositories: a rough size of the developer community that follows it.", get: (r) => r.stars, show: (r) => (ok(r.stars) ? <span className="whitespace-nowrap font-mono" title={`${int(r.stars)} stars, ${int(r.forks)} forks (copies developers made to build on), ${int(r.watchers)} watching`}>{count(r.stars)} <span className="text-muted">★</span> · {count(r.forks)} <span className="text-muted">forks</span></span> : DASH), numeric: true },
  { id: "npm", label: "Kit downloads, 28 days", hover: "Downloads of the developer kits the project publishes on npm, last 28 days, with the change against the 28 days before. Build servers count too, so it is a rough sign of use.", get: (r) => r.npmLast28, show: (r) => (ok(r.npmLast28) ? <span className="whitespace-nowrap font-mono">{count(r.npmLast28)} <span className={tone(r.npmTrend)}>{signedPct(r.npmTrend)}</span></span> : <span className="text-xs text-muted">{npmGapWords(r)}</span>), numeric: true },
  { id: "news", label: "News, 7 days", hover: "Distinct stories naming the coin in the site's news feeds (CoinDesk, The Block, Decrypt and others) in 7 days, and their tone over 14 days by the site's word list. Untested as a signal.", get: (r) => r.news?.stories7 ?? null, show: (r) => (r.news ? <span className="whitespace-nowrap"><span className="font-mono">{r.news.stories7}</span> <span className="text-xs text-muted">{r.news.tone === DASH ? "" : r.news.tone}</span></span> : DASH), numeric: true },
  { id: "release", label: "Last release", hover: "The newest published release on the project's listed repositories, and how many were published in the last 90 days.", get: (r) => r.lastRelease?.at ?? null, show: (r) => (r.lastRelease ? <span className="whitespace-nowrap text-xs" title={`${r.lastRelease.repo} ${r.lastRelease.tag}`}>{dayOnly(r.lastRelease.at)}{ok(r.releases90) && r.releases90 > 0 ? <span className="text-muted"> · {r.releases90} in 90 days</span> : null}</span> : DASH) },
];

/** The table in a few plain lines: how much work across all coins, and who stands out (facts about code, not price). */
function DevSummary({ rows }: { rows: CoinDevRow[] }) {
  const coded = rows.filter((r) => r.kind !== "none" && ok(r.commits12));
  if (coded.length < 3) return null;
  const total = coded.reduce((s, r) => s + (r.commits12 ?? 0), 0);
  const people = coded.reduce((s, r) => s + (r.contributors12 ?? 0), 0);
  const by = (f: (r: CoinDevRow) => number | null, n = 3) => coded.filter((r) => ok(f(r))).sort((a, b) => f(b)! - f(a)!).slice(0, n);
  const busiest = by((r) => r.commits12);
  const rising = by((r) => ((r.commitsPrior12 ?? 0) >= 12 ? r.trend : null));
  const falling = by((r) => ((r.commitsPrior12 ?? 0) >= 12 && ok(r.trend) ? -r.trend : null));
  const quiet = coded.filter((r) => (r.commits12 ?? 0) === 0).map((r) => r.coin);
  const list = (xs: CoinDevRow[], f: (r: CoinDevRow) => string) => xs.map((r) => `${r.coin} (${f(r)})`).join(", ");
  return (
    <ul className="mt-3 grid gap-1 rounded-lg border border-border bg-bg px-3 py-2 text-sm sm:grid-cols-2">
      <li><span className="text-muted">Across {coded.length} coins, last 12 weeks: </span><span className="font-mono">{int(total)}</span> commits by <span className="font-mono">{int(people)}</span> people (a person on two coins counts twice).</li>
      <li><span className="text-muted">Busiest: </span>{list(busiest, (r) => `${int(r.commits12)} commits`)}</li>
      {rising.length > 0 && <li><span className="text-muted">Coding picked up most: </span><span className="text-up">{list(rising, (r) => signedPct(r.trend))}</span></li>}
      {falling.length > 0 && <li><span className="text-muted">Coding slowed most: </span><span className="text-down">{list(falling, (r) => signedPct(r.trend))}</span></li>}
      {quiet.length > 0 && <li className="sm:col-span-2"><span className="text-muted">No commits on the main branch in 12 weeks: </span>{quiet.join(", ")} (finished or quiet public code; see each coin's note)</li>}
      <li className="sm:col-span-2 text-xs text-muted">These describe the code, not the price: the registered test found coding activity does not reliably call the price (see the answer above).</li>
    </ul>
  );
}

type RankBy = "score" | "commits" | "people" | "work" | "growth" | "sector";
const RANK_BY: Array<{ id: RankBy; label: string; what: string; get: (r: CoinDevRow) => number | null; show: (r: CoinDevRow) => string }> = [
  { id: "score", label: "Overall", what: "the coding activity score (commits, people, work done and releases together, 0 to 100)", get: (r) => r.score, show: (r) => `${r.score} of 100` },
  { id: "commits", label: "Commits", what: "commits in the last 12 weeks", get: (r) => r.commits12, show: (r) => `${int(r.commits12)}${r.peopleFloor ? "+" : ""} commits` },
  { id: "people", label: "People", what: "different people who made a commit in the last 12 weeks", get: (r) => r.contributors12, show: (r) => `${int(r.contributors12)} people` },
  { id: "work", label: "Work done", what: "pull requests merged plus issues closed in the last 30 days", get: (r) => (ok(r.prsMerged30) || ok(r.issuesClosed30) ? (r.prsMerged30 ?? 0) + (r.issuesClosed30 ?? 0) : null), show: (r) => `${int((r.prsMerged30 ?? 0) + (r.issuesClosed30 ?? 0))} merged or closed` },
  { id: "growth", label: "Fastest growing", what: "the change in commits, last 12 weeks against the 12 before (coins with at least 12 commits before)", get: (r) => ((r.commitsPrior12 ?? 0) >= 12 && ok(r.trend) ? r.trend : null), show: (r) => `${signedPct(r.trend)} (${int(r.commitsPrior12)} → ${int(r.commits12)})` },
];

/** When the GitHub figures were read: the oldest and newest across the coins, so "as of" never overstates freshness. */
function ReadSpan({ rows }: { rows: CoinDevRow[] }) {
  const ats = rows.map((r) => r.githubAt).filter((x): x is string => !!x).sort();
  if (!ats.length) return <span className="text-xs text-muted">GitHub figures not read yet</span>;
  const first = ats[0], last = ats[ats.length - 1];
  return <span className="text-xs text-muted" title="Commits and the people behind them are read again every 12 hours, stars and forks daily, pull requests, issues and releases every 2 days">GitHub figures read {first.slice(0, 13) === last.slice(0, 13) ? when(last) : `${when(first)} to ${when(last)}`}</span>;
}

/** The coin's rank by coding activity and how it moved since an earlier day's snapshot. */
function RankCell({ r }: { r: CoinDevRow }) {
  if (!ok(r.rank)) return <span className="mr-1 inline-block w-12" />;
  const d = ok(r.rankWas) ? r.rankWas - r.rank : null;
  return (
    <span className="mr-1 inline-block w-12 text-right font-mono text-xs text-muted" title={ok(r.rankWas) ? `Rank by coding activity; #${r.rankWas} on ${dayOnly(r.rankWasDay)}` : "Rank by coding activity"}>
      #{r.rank}
      {d ? <span className={d > 0 ? "text-up" : "text-down"}>{d > 0 ? `▲${d}` : `▼${-d}`}</span> : null}
    </span>
  );
}

/** Each of a coin's repositories on its own, so a figure can be traced to the code it came from. */
function RepoDetail({ r }: { r: CoinDevRow }) {
  return (
    <div className="space-y-1 text-xs">
      <p className="text-muted">{r.note}.{ok(r.top3Share) ? ` The three most active people made ${Math.round(r.top3Share * 100)}% of the 12 weeks' commits.` : ""}</p>
      <table className="w-full text-left">
        <thead className="text-muted">
          <tr><th className="pr-2 font-normal">Repository</th><th className="pr-2 text-right font-normal">Commits, 12 weeks</th><th className="pr-2 text-right font-normal">People</th><th className="pr-2 text-right font-normal">Stars</th><th className="pr-2 font-normal">Last code change</th><th className="font-normal">Read</th></tr>
        </thead>
        <tbody>
          {r.repoDetail.map((d, i) => (
            <tr key={d.repo}>
              <td className="pr-2"><a href={`https://github.com/${d.repo}`} target="_blank" rel="noreferrer" className="underline underline-offset-2">{d.repo}</a>{i === 0 ? <span className="ml-1 text-muted">(main)</span> : null}{d.missing ? <span className="ml-1 text-down">not found on GitHub</span> : d.archived ? <span className="ml-1 text-down">archived</span> : null}</td>
              <td className="pr-2 text-right font-mono">{int(d.commits12)}</td>
              <td className="pr-2 text-right font-mono">{int(d.people)}</td>
              <td className="pr-2 text-right font-mono">{count(d.stars)}</td>
              <td className="pr-2">{dayOnly(d.lastPush)}</td>
              <td className="text-muted">{when(d.at)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Coding work by sector: the sector's commits and people summed, and its busiest coin. */
function SectorRanking({ rows }: { rows: CoinDevRow[] }) {
  const coded = rows.filter((r) => r.kind !== "none" && ok(r.commits12));
  const by = new Map<string, CoinDevRow[]>();
  for (const r of coded) by.set(r.sector, [...(by.get(r.sector) ?? []), r]);
  const list = [...by.entries()].map(([sector, rs]) => ({ sector, rs, commits: rs.reduce((s, r) => s + (r.commits12 ?? 0), 0), people: rs.reduce((s, r) => s + (r.contributors12 ?? 0), 0), top: [...rs].sort((a, b) => (b.commits12 ?? 0) - (a.commits12 ?? 0))[0] })).sort((a, b) => b.commits - a.commits);
  const max = Math.max(1, ...list.map((x) => x.commits));
  return (
    <ol className="mt-2 space-y-1">
      {list.map((x, i) => (
        <li key={x.sector} className="grid grid-cols-[2.25rem_8.5rem_1fr] items-center gap-2 text-sm sm:grid-cols-[2.25rem_11rem_1fr_18rem]">
          <span className="text-right font-mono text-muted">#{i + 1}</span>
          <span className="truncate">{x.sector} <span className="text-xs text-muted">({x.rs.length} {x.rs.length === 1 ? "coin" : "coins"})</span></span>
          <span className="h-2.5 rounded bg-border" aria-hidden><span className="block h-2.5 rounded bg-primary" style={{ width: `${Math.max(2, (x.commits / max) * 100)}%` }} /></span>
          <span className="col-span-3 pl-[2.75rem] font-mono text-xs text-muted sm:col-span-1 sm:pl-0 sm:text-sm sm:text-fg">{int(x.commits)} commits · {int(x.people)} people<span className="block text-xs text-muted">busiest: {x.top.coin} ({int(x.top.commits12)})</span></span>
        </li>
      ))}
    </ol>
  );
}

/** The ranking (owner 2026-12-07: "let's do a ranking in regards to who has the most dev activity"): facts about code, not price. */
function DevRanking({ rows }: { rows: CoinDevRow[] }) {
  const [by, setBy] = useState<RankBy>("score");
  const [all, setAll] = useState(false);
  // Bars grow from zero once on mount and again when the measure changes.
  const [grown, setGrown] = useState(false);
  useEffect(() => { setGrown(false); const t = setTimeout(() => setGrown(true), 30); return () => clearTimeout(t); }, [by]);
  const m = RANK_BY.find((x) => x.id === by) ?? RANK_BY[0];
  const ranked = rows.filter((r) => r.kind !== "none" && ok(m.get(r))).sort((a, b) => m.get(b)! - m.get(a)! || a.coin.localeCompare(b.coin));
  if (ranked.length < 3) return null;
  const max = Math.max(...ranked.map((r) => Math.abs(m.get(r)!)), 1e-9);
  const shown = all ? ranked : ranked.slice(0, 10);
  const top = ranked[0];
  return (
    <div className="mt-3 rounded-lg border border-border bg-bg px-3 py-3">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="text-base font-semibold">Ranking: who is building the most</h3>
        <div className="flex flex-wrap gap-1" role="tablist" aria-label="Rank by">
          {[...RANK_BY, { id: "sector" as const, label: "By sector" }].map((x) => (
            <button key={x.id} type="button" role="tab" aria-selected={by === x.id} onClick={() => setBy(x.id)} className={`min-h-9 rounded-full border px-3 text-xs ${by === x.id ? "border-primary text-primary" : "border-border text-muted hover:text-fg"}`}>
              {x.label}
            </button>
          ))}
        </div>
      </div>
      {by === "sector" ? (
        <>
          <p className="mt-1 text-sm">Coding work by sector, last 12 weeks: commits and people summed over the sector's coins (a person on two coins counts twice).</p>
          <SectorRanking rows={rows} />
        </>
      ) : (
      <>
      <p className="mt-1 text-sm">
        <span className="font-semibold">{top.name}</span> ranks first of {ranked.length} by {m.what}: {m.show(top)}.
      </p>
      <Boxed always label="Ranking of coins by coding work" max={52} className="mt-3">
      <ol className="space-y-1.5">
        {shown.map((r, i) => {
          const v = m.get(r)!;
          const share = Math.max(0.02, Math.abs(v) / max);
          const podium = i < 3;
          const neg = by === "growth" && v < 0;
          const tint = neg ? "var(--color-down)" : by === "growth" ? "var(--color-up)" : "var(--color-primary)";
          const fill = { background: `linear-gradient(90deg, color-mix(in srgb, ${tint} 25%, transparent), ${tint})`, boxShadow: podium ? `0 0 14px color-mix(in srgb, ${tint} 55%, transparent)` : undefined };
          return (
            <li key={r.coin} className={`grid grid-cols-[2.25rem_1fr_auto] items-center gap-x-3 gap-y-1 rounded-lg border px-2.5 py-2 text-sm transition-colors hover:border-border-strong sm:grid-cols-[2.25rem_11rem_1fr_4.75rem_15rem] ${podium ? "border-border-strong bg-surface" : "border-transparent"}`}>
              <span className={`grid h-7 w-7 place-items-center justify-self-end rounded-full font-mono text-xs ${podium ? "bg-primary font-semibold text-primary-ink" : "border border-border text-muted"}`}>{i + 1}</span>
              <span className="truncate">
                <span className="font-mono font-semibold">{r.coin}</span> <span className="text-xs text-muted">{r.name}</span>
                {by === "score" && ok(r.rankWas) && r.rankWas !== r.rank ? <span className={`ml-1 font-mono text-xs ${r.rankWas > r.rank! ? "text-up" : "text-down"}`} title={`#${r.rankWas} on ${dayOnly(r.rankWasDay)}`}>{r.rankWas > r.rank! ? `▲${r.rankWas - r.rank!}` : `▼${r.rank! - r.rankWas}`}</span> : null}
              </span>
              <span className="justify-self-end font-mono text-sm font-semibold tabular-nums sm:order-last sm:hidden">{m.show(r)}</span>
              {by === "growth" ? (
                <span className="relative col-span-3 h-3 rounded-full bg-border/60 sm:col-span-1" aria-hidden>
                  <span className="absolute inset-y-0 left-1/2 w-px bg-border-strong" />
                  <span className="absolute inset-y-0 rounded-full transition-[width] duration-700 ease-out motion-reduce:transition-none" style={{ ...fill, background: neg ? `linear-gradient(270deg, color-mix(in srgb, ${tint} 25%, transparent), ${tint})` : fill.background, width: grown ? `${share * 50}%` : "0%", ...(neg ? { right: "50%" } : { left: "50%" }) }} />
                </span>
              ) : (
                <span className="relative col-span-3 h-3 rounded-full bg-border/60 sm:col-span-1" aria-hidden>
                  <span className="absolute inset-y-0 left-0 rounded-full transition-[width] duration-700 ease-out motion-reduce:transition-none" style={{ ...fill, width: grown ? `${share * 100}%` : "0%", transitionDelay: `${Math.min(i, 12) * 35}ms` }}>
                    <span className="absolute right-0 top-1/2 h-2 w-2 -translate-y-1/2 translate-x-1/2 rounded-full bg-fg/90" />
                  </span>
                </span>
              )}
              <span className={`hidden sm:block ${neg ? "text-down" : r.rising ? "text-up" : "text-muted"}`} title="Commits per week, last 12 weeks"><Spark xs={r.weekly} /></span>
              <span className="col-span-3 sm:col-span-1">
                <span className="hidden font-mono text-sm font-semibold tabular-nums sm:block">{m.show(r)}</span>
                {by === "score" ? (
                  <span className="mt-0.5 flex flex-wrap gap-1 font-mono text-[11px] text-muted">
                    <span className="rounded border border-border px-1">{int(r.commits12)} commits</span>
                    <span className="rounded border border-border px-1">{int(r.contributors12)} people</span>
                    <span className="rounded border border-border px-1">{int((r.prsMerged30 ?? 0) + (r.issuesClosed30 ?? 0))} work done</span>
                    {ok(r.releases90) && r.releases90 > 0 ? <span className="rounded border border-border px-1">{r.releases90} releases</span> : null}
                  </span>
                ) : null}
              </span>
            </li>
          );
        })}
      </ol>
      </Boxed>
      {ranked.length > 10 && (
        <button type="button" onClick={() => setAll((x) => !x)} className="mt-2 min-h-9 rounded-lg border border-border px-3 text-xs text-muted hover:text-fg">
          {all ? "Show the top 10" : `Show all ${ranked.length}`}
        </button>
      )}
      </>
      )}
      <p className="mt-2 text-xs text-muted">From each coin's public GitHub repositories (listed in the table's notes). Kits stand in where a chain's own code is closed, so those coins rank lower than their real work. A ranking of code, not of the price: the registered test found coding activity does not reliably call the price.</p>
    </div>
  );
}

export function CryptoDevTable() {
  const fetchView = useServerFn(loadCryptoDevView);
  const view = useLoad<CryptoDevView>(() => fetchView(), [fetchView]);
  const [sort, setSort] = useState<{ id: string; down: boolean }>({ id: "score", down: true });
  const [find, setFind] = useState("");
  const [sector, setSector] = useState<Sector | "all">("all");
  const [noRepo, setNoRepo] = useState(false);
  const all = useMemo(() => view?.rows ?? [], [view]);
  const cols = useMemo(() => COLS.filter((c) => c.id === "sector" || all.some((r) => c.get(r) != null)), [all]);
  const rows = useMemo(() => {
    const q = find.trim().toUpperCase();
    const col = COLS.find((c) => c.id === sort.id) ?? COLS[1];
    return all
      .filter((r) => (noRepo ? true : r.kind !== "none"))
      .filter((r) => sector === "all" || r.sector === sector)
      .filter((r) => !q || r.coin.includes(q) || r.name.toUpperCase().includes(q))
      .sort((a, b) => {
        const x = col.get(a), y = col.get(b);
        if (x == null && y == null) return a.coin.localeCompare(b.coin);
        if (x == null) return 1;
        if (y == null) return -1;
        const c = typeof x === "number" && typeof y === "number" ? x - y : String(x).localeCompare(String(y));
        return sort.down ? -c : c;
      });
  }, [all, find, sector, noRepo, sort]);
  const withRepo = all.filter((r) => r.kind !== "none").length;
  const [open, setOpen] = useState<string | null>(null);
  // tabs2 B: below 640 px the table keeps the coin, its coding activity score and its trend; "More columns" brings back
  // the other columns (16 columns and 1,200 px on a 375 px screen before).
  const [allCols, setAllCols] = useState(false);
  // Coins with public code whose figures are not read yet are listed in one line under the table, not as rows of dashes.
  const hasFigures = (r: (typeof all)[number]) => COLS.some((c) => c.id !== "sector" && c.id !== "news" && c.get(r) != null);
  const waiting = rows.filter((r) => r.kind !== "none" && !hasFigures(r));
  const shownRows = rows.filter((r) => r.kind === "none" || hasFigures(r));
  return (
    <section className="rounded-xl border border-border bg-surface p-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-lg font-semibold">Developers and community, per coin</h2>
        {view && <ReadSpan rows={view.rows} />}
      </div>
      {view && <StaleBanner at={view.rows.map((r) => r.githubAt).filter((x): x is string => !!x).sort().pop() ?? null} every="1 day" what="table of GitHub figures" />}
      {view === undefined && <p className="mt-2 text-sm text-muted">Reading the stored developer figures…</p>}
      {view === null && <p className="mt-2 text-sm text-muted">The developer figures did not load.</p>}
      {view && (
        <>
          <div className="mt-2">
            <PlainAnswer plain={view.plain} />
          </div>
          <DevSummary rows={all} />
          <DevRanking rows={all} />
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <input value={find} onChange={(e) => setFind(e.target.value)} placeholder="Find a coin, e.g. SOL" aria-label="Find a coin" className="w-44 rounded-md border border-border bg-bg px-2 py-1 text-sm" />
            <span className="text-xs text-muted">
              Showing {shownRows.length} of {noRepo ? all.length : withRepo} coins{noRepo ? "" : ` with public code (${all.length - withRepo} more have none)`}
            </span>
          </div>
          <Fold summary="Filter" hint="by group, or include coins with no public code" className="mt-2 rounded-lg border border-border">
            <div className="flex flex-wrap gap-2">
              {(["all", ...SECTORS] as Array<Sector | "all">).map((s) => (
                <button key={s} type="button" onClick={() => setSector(s)} className={`rounded-full border px-2.5 py-0.5 text-xs ${sector === s ? "border-primary text-primary" : "border-border text-muted hover:text-fg"}`}>
                  {s === "all" ? "Every group" : s}
                </button>
              ))}
              <label className="ml-2 flex items-center gap-1 text-xs text-muted">
                <input type="checkbox" checked={noRepo} onChange={(e) => setNoRepo(e.target.checked)} /> include coins with no public code
              </label>
            </div>
          </Fold>
          <Boxed always label="Every coin's developer figures" max={70} className="mt-3">
          <WideTable full className="overflow-x-auto">
            <table className={`w-full text-left text-sm ${allCols ? "min-w-[1200px]" : "sm:min-w-[1200px]"}`}>
              <thead className="text-xs text-muted">
                <tr>
                  <th className="py-1 pr-2 font-normal">Coin</th>
                  {cols.map((c) => (
                    <th key={c.id} className={`py-1 pr-2 font-normal ${c.numeric ? "text-right" : ""} ${phoneColClass(c.id, allCols)}`}>
                      <button type="button" title={c.hover} className="underline decoration-dotted underline-offset-2 hover:text-fg" onClick={() => setSort((s) => ({ id: c.id, down: s.id === c.id ? !s.down : true }))}>
                        {c.label}
                        {sort.id === c.id ? (sort.down ? " ↓" : " ↑") : ""}
                      </button>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {shownRows.map((r) => (
                  <Fragment key={r.coin}>
                  <tr className="border-t border-border align-middle">
                    <td className="py-1 pr-2 whitespace-nowrap">
                      {r.repos.length ? (
                        <button type="button" aria-expanded={open === r.coin} aria-label={`Each repository of ${r.name}`} title="Each repository on its own" onClick={() => setOpen((o) => (o === r.coin ? null : r.coin))} className="mr-1 inline-block w-5 text-muted hover:text-fg">{open === r.coin ? "▾" : "▸"}</button>
                      ) : <span className="mr-1 inline-block w-5" />}
                      <RankCell r={r} />
                      <a className="font-mono font-semibold underline underline-offset-2" href={`?tab=markets&s=${encodeURIComponent(`${r.coin}-USD`)}&k=crypto&n=${encodeURIComponent(r.name)}`}>{r.coin}</a>
                      <span className="ml-1 text-xs text-muted" title={r.repos.length ? `Code read: ${r.repos.join(", ")}. ${r.note}.` : r.note}>{r.name}</span>
                    </td>
                    {r.kind === "none" ? (
                      <>
                        <td className="py-1 pr-2">{r.sector}</td>
                        <td colSpan={cols.length - 1} className="py-1 pr-2 text-xs text-muted">No public code: {r.note}.{r.news ? ` News, 7 days: ${r.news.stories7}.` : ""}</td>
                      </>
                    ) : (
                      cols.map((c) => (
                        <td key={c.id} className={`py-1 pr-2 ${c.numeric ? "text-right" : ""} ${phoneColClass(c.id, allCols)}`}>{c.show(r)}</td>
                      ))
                    )}
                  </tr>
                  {open === r.coin && (
                    <tr className="bg-bg">
                      <td colSpan={cols.length + 1} className="px-2 py-2" data-card="wide">
                        <RepoDetail r={r} />
                      </td>
                    </tr>
                  )}
                  </Fragment>
                ))}
              </tbody>
            </table>
          </WideTable>
          </Boxed>
          <button type="button" aria-expanded={allCols} onClick={() => setAllCols((on) => !on)} className="mt-2 min-h-11 rounded-lg border border-border px-3 text-sm text-muted hover:text-fg sm:hidden">
            {allCols ? "Fewer columns" : `More columns (${cols.length + 1} in all)`}
          </button>
          {waiting.length > 0 && (
            <p className="mt-2 text-sm text-muted">
              Still being read from GitHub ({waiting.length} {waiting.length === 1 ? "coin" : "coins"}): {waiting.map((r) => r.coin).join(", ")}. GitHub lets a reader without a key ask about 60 times an hour, so the site reads a few coins each run and fills these in over the next few hours; nothing is guessed meanwhile.
            </p>
          )}
          {view.notes.map((n) => (
            <p key={n} className="mt-2 text-xs text-muted">{n}</p>
          ))}
          <Fold summary="How this is measured, and the test" hint="sources, the score's formula, the forward record" className="mt-3 rounded-lg border border-border">
            <div className="space-y-2 text-xs text-muted">
              <p>Coding activity score: {view.formula}. It describes the code, not the price.</p>
              {view.history && (
                <p>
                  The registered test (2026-12-07-crypto-dev-history, run {view.history.generated} on {view.history.coinsRead} coins with public node or contract code): {view.history.headline}{" "}
                  {view.history.parts.map((p) => `${p.h} days: ${p.weeks} weeks, ${p.flaggedRows} coin-weeks after a jump; they did ${signedPct(p.meanD, 1)} against the other coins on average (t ${ok(p.t) ? p.t.toFixed(1) : DASH}).`).join(" ")}{" "}
                  {view.history.influence.filter(Boolean).map((x) => `Without ${x!.coin}, ${x!.h} days: ${signedPct(x!.meanDWithout, 1)}.`).join(" ")} One year of weekly history is a small sample, and GitHub's weekly counts are read today, so later merges can move past weeks.
                </p>
              )}
              <p>
                The forward record (2026-12-07-crypto-dev-forward) writes the same flag each week before the outcome, from the week of {dayOnly(view.forward.first)}: {view.forward.rows} coin-weeks written, {view.forward.graded30} graded at 30 days and {view.forward.graded90} at 90, {view.forward.missed} missed. {view.forward.judged ? `Judged: ${view.forward.judged}.` : "Nothing judged yet; it decides at 26 weeks with 90-day outcomes or on 31 Dec 2027."}
              </p>
              <p>Sources: GitHub's public API (each coin's repositories, reviewed by hand on 7 Dec 2026, read a few at a time without a key: commit counts and the people behind them every 12 hours, stars and forks daily, pull requests, issues and releases every 2 days; every repository was read in full on 7 Dec 2026 to fill the table, and the rotation refreshes it from there). Commits and people are counted from GitHub's commit list, because GitHub's weekly counter read 0 for some large repositories (Solana's Agave: 0 against 1,151 that day, npm download counts, and the site's own news feeds. A coin's sector and repositories come from the site's reviewed table; "no public code" is said where true. CoinGecko's community figures were empty without a key, so GitHub stars stand in for community size.</p>
            </div>
          </Fold>
          <DevAdoptionBlocks />
        </>
      )}
    </section>
  );
}

// ------------------------------------------------------------------ the coin page's card

export function CoinDevCard({ id, name }: { id: string; name: string }) {
  const fetchCoin = useServerFn(loadCoinDevView);
  const v = useLoad<CoinDevView>(() => fetchCoin({ data: { id } }), [fetchCoin, id]);
  if (v === null) return null;
  return (
    <section className="rounded-xl border border-border bg-surface p-4">
      <h3 className="text-sm font-medium">{name}: developers and community</h3>
      {v === undefined && <p className="mt-2 text-sm text-muted">Reading the stored developer figures…</p>}
      {v && (
        <div className="mt-2 space-y-2">
          <PlainAnswer plain={v.plain} />
          {v.row.kind === "none" ? (
            <p className="text-sm">No public code to measure: {v.row.note}.</p>
          ) : (
            <>
              <p className="text-sm">
                {v.row.commits12 == null ? (
                  <>GitHub's commit counts for {v.row.repos.join(", ")} have not been read yet.</>
                ) : (
                  <>
                    {int(v.row.commits12)} commits in the last 12 weeks against {int(v.row.commitsPrior12)} in the 12 before (<span className={tone(v.row.trend)}>{signedPct(v.row.trend)}</span>
                    {v.row.rising ? ", a jump by the test's rule" : v.row.falling ? ", a clear fall" : ""}) <Spark xs={v.row.weekly} />. Coding activity {ok(v.row.score) ? `${v.row.score} of 100` : DASH} against {v.ranked} coins.
                  </>
                )}
              </p>
              <dl className="grid grid-cols-2 gap-x-4 gap-y-1 text-sm sm:grid-cols-4">
                <div><dt className="text-xs text-muted" title="Different people (GitHub accounts, bots left out) who made a commit in the last 84 days">People coding, 12 weeks</dt><dd className="font-mono">{int(v.row.contributors12)}</dd></div>
                <div><dt className="text-xs text-muted" title="Pull requests merged and issues closed in 30 days">Work done, 30 days</dt><dd className="font-mono">{ok(v.row.prsMerged30) || ok(v.row.issuesClosed30) ? `${int(v.row.prsMerged30)} merged · ${int(v.row.issuesClosed30)} closed` : DASH}</dd></div>
                <div><dt className="text-xs text-muted" title="Stars on the project's repositories: a rough size of the developer community">Developer following</dt><dd className="font-mono">{count(v.row.stars)} stars · {count(v.row.forks)} forks</dd></div>
                <div><dt className="text-xs text-muted">Last release</dt><dd className="text-xs">{v.row.lastRelease ? `${v.row.lastRelease.tag}, ${dayOnly(v.row.lastRelease.at)}` : DASH}</dd></div>
                {v.row.npm.length > 0 && <div><dt className="text-xs text-muted" title={`npm downloads of ${v.row.npm.join(", ")}`}>Kit downloads, 28 days</dt><dd className="font-mono">{count(v.row.npmLast28)} <span className={tone(v.row.npmTrend)}>{signedPct(v.row.npmTrend)}</span></dd></div>}
                <div><dt className="text-xs text-muted" title="Distinct stories naming the coin in the site's news feeds; tone by the site's word list (untested)">News, 7 / 30 days</dt><dd className="font-mono">{v.row.news ? `${v.row.news.stories7} / ${v.row.news.stories30}` : DASH} <span className="text-xs text-muted">{v.row.news && v.row.news.tone !== DASH ? v.row.news.tone : ""}</span></dd></div>
              </dl>
              <p className="text-xs text-muted">
                Source: GitHub ({v.row.repos.map((r) => <a key={r} href={`https://github.com/${r}`} target="_blank" rel="noreferrer" className="mr-1 hover:underline">{r}</a>)}; {v.row.note}), read {when(v.row.githubAt)}
                {v.row.npm.length ? `; npm, read ${when(v.row.npmAt)}` : ""}; the site's news feeds. {v.row.gaps.length ? `Not yet read: ${v.row.gaps.join("; ")}.` : ""}
              </p>
            </>
          )}
          {v.notes.map((n) => (
            <p key={n} className="text-xs text-muted">{n}</p>
          ))}
        </div>
      )}
    </section>
  );
}

// ------------------------------------------------------------------ the whole market at a glance

const pctPts = (v: number | null | undefined, d = 1) => (ok(v) ? fmtSigned(v, d, "%") : DASH);

function Tile({ label, hover, value, sub, source, at }: { label: string; hover: string; value: ReactNode; sub?: ReactNode; source: string; at: string | null }) {
  return (
    <div className="rounded-lg border border-border bg-bg px-3 py-2" title={hover}>
      <p className="text-xs text-muted underline decoration-dotted underline-offset-2">{label}</p>
      <p className="mt-0.5 font-mono text-base">{value}</p>
      {sub && <p className="text-xs">{sub}</p>}
      <p className="mt-1 text-[11px] text-muted">{source}, {when(at)}</p>
    </div>
  );
}

export function CryptoGlanceCard() {
  const fetchGlance = useServerFn(loadCryptoGlanceView);
  const g = useLoad<CryptoGlance>(() => fetchGlance(), [fetchGlance]);
  return (
    <section className="rounded-xl border border-border bg-surface p-4">
      <h2 className="text-lg font-semibold">The whole crypto market at a glance</h2>
      {g === undefined && <p className="mt-2 text-sm text-muted">Reading the kept market figures…</p>}
      {g === null && <p className="mt-2 text-sm text-muted">The market figures did not load.</p>}
      {g && (
        <>
          <div className="mt-2">
            <PlainAnswer plain={g.plain} />
          </div>
          <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4">
            <Tile label="Bitcoin's share of all crypto" hover="Bitcoin's market value as a share of every coin's. Rising often means money moving out of smaller coins." value={ok(g.btcShare.value) ? `${g.btcShare.value.toFixed(1)}%` : DASH} sub={<span>All crypto {big(g.totalValue.value)} <span className={tone(g.totalChange24h.value)}>{pctPts(g.totalChange24h.value)} in 24 hours</span></span>} source={g.btcShare.source} at={g.btcShare.at} />
            <Tile label="Dollar stablecoins" hover="Coins meant to hold a dollar, in circulation. Rising supply is often read as cash waiting on the sidelines; it was one of the drivers tested and found no edge." value={big(g.stables.value)} sub={<span><span className={tone(g.stables.change7d)}>{pctPts(g.stables.change7d)}</span> in 7 days, <span className={tone(g.stables.change30d)}>{pctPts(g.stables.change30d)}</span> in 30</span>} source={g.stables.source} at={g.stables.at} />
            {g.funding.some((f) => ok(f.mean7d)) && (
              <Tile label="Funding paid by buyers" hover="What traders betting on a rise with perpetual futures paid those betting on a fall, per 8 hours, averaged over 7 days. High means crowded bets on a rise." value={g.funding.map((f) => `${f.coin} ${ok(f.mean7d) ? `${(f.mean7d * 100).toFixed(4)}%` : DASH}`).join(" · ")} sub="per 8 hours, 7-day average" source={g.funding[0].source} at={g.funding[0].at} />
            )}
            {g.premium.some((p) => ok(p.perp) || ok(p.annualised)) && (
              <Tile label="Futures price over spot" hover="How far futures trade above the coin's own price: the perpetual now, and the next dated future at a yearly rate. A big premium means traders pay up to bet on a rise." value={g.premium.map((p) => `${p.coin} ${pctPts(p.perp, 2)}`).join(" · ")} sub={g.premium.map((p) => (ok(p.annualised) ? `${p.coin} ${p.contract ?? ""} ${pctPts(p.annualised)} a year` : null)).filter(Boolean).join(" · ") || null} source={g.premium[0].source} at={g.premium[0].at} />
            )}
            {g.openBets.some((o) => ok(o.usd)) && (
              <Tile label="Open futures bets" hover="The dollar value of futures positions still open on OKX, against a week ago. Rising means more borrowed money in the market, so bigger swings either way." value={g.openBets.map((o) => `${o.coin} ${big(o.usd)}`).join(" · ")} sub={g.openBets.map((o) => (ok(o.usd) && ok(o.weekAgo) && o.weekAgo > 0 ? `${o.coin} ${signedPct(o.usd / o.weekAgo - 1, 1)} in a week` : null)).filter(Boolean).join(" · ") || null} source={g.openBets[0].source} at={g.openBets[0].at} />
            )}
            {g.etf && (
              <Tile label="US bitcoin fund flows" hover="Money into (+) or out of (−) the US spot bitcoin funds, in millions of dollars. Flows tend to follow the price as much as lead it." value={`${ok(g.etf.sum5) ? `${g.etf.sum5 > 0 ? "+" : g.etf.sum5 < 0 ? "−" : ""}$${Math.abs(g.etf.sum5).toFixed(0)}M` : DASH}`} sub={`5 trading days; 20 days ${ok(g.etf.sum20) ? `${g.etf.sum20 > 0 ? "+" : g.etf.sum20 < 0 ? "−" : ""}$${Math.abs(g.etf.sum20).toFixed(0)}M` : DASH}, through ${g.etf.through ?? DASH}`} source={g.etf.source} at={g.etf.at} />
            )}
          </div>
          <p className="mt-2 text-xs text-muted">Token unlock calendar: {g.unlocks} Each figure is the site's kept copy of an existing reader, re-read at that reader's own pace; "–" means it has not been read.</p>
        </>
      )}
    </section>
  );
}

// ------------------------------------------------------------------ the sector heatmap (fed by the exchange board)

export function SectorHeatmap({ rows, at }: { rows: readonly HeatInput[]; at: string | null }) {
  const { groups, unsorted } = useMemo(() => sectorHeat(rows), [rows]);
  if (!groups.length) return null;
  const shade = (m: number) => {
    const a = Math.min(0.55, Math.abs(m) * 8 + 0.08);
    return m >= 0 ? `rgba(22, 163, 74, ${a})` : `rgba(220, 38, 38, ${a})`;
  };
  return (
    <div className="mt-3">
      <p className="text-sm">
        <span className="font-medium">By group, last 24 hours.</span> <span className="text-muted">Up or down next? This only shows what already happened; no test here has shown that a group's day tells you its next one.</span>
      </p>
      <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5">
        {groups.map((g) => (
          <div key={g.sector} className="rounded-lg border border-border px-3 py-2" style={{ background: shade(g.mean) }} title={`Average 24-hour change of ${g.n} coins, each counted once whatever its size. Best ${g.best?.coin ?? DASH}, worst ${g.worst?.coin ?? DASH}.`}>
            <p className="text-xs font-medium">{g.sector}</p>
            <p className="font-mono text-base">{signedPct(g.mean, 1)}</p>
            <p className="text-[11px] text-muted">{g.n} coins · best {g.best?.coin} {signedPct(g.best?.change, 1)} · worst {g.worst?.coin} {signedPct(g.worst?.change, 1)}</p>
          </div>
        ))}
      </div>
      <p className="mt-1 text-[11px] text-muted">Groups from the site's reviewed table of {CRYPTO_PROJECTS.length} coins; the other {unsorted} coins on the exchanges are not sorted into groups. Coinbase 24-hour change where Coinbase trades the coin, else Binance's; read {when(at)}.</p>
    </div>
  );
}
