// models8 (2026-12-23): "How good are our predictions?" on the Track record tab, and the hook that gives every shown chance
// its one-line live record for a hover. Every figure is from the one dated read in src/lib/models8-results.ts (register
// 2026-12-23-models8-live-scorecard-read); the results file is loaded only when a page asks for it. Nothing is scored here.
import { useEffect, useState } from "react";
import { TestLink } from "@/components/ui/site-link";
import { WideTable } from "@/components/ui/wide-table";
import { usePhoneRows } from "@/components/ui/phone-list";
import { challengerLines, scorecardLead, scorecardRows, standing, trackLine, worstGap, type Band, type Results } from "@/lib/models8/track-record";

let cache: Promise<Results | null> | null = null;
const loadResults = () => (cache ??= import("@/lib/models8-results").then((m) => (m.models8Results as Results | null) ?? null).catch(() => null));

function useResults(): Results | null {
  const [res, setRes] = useState<Results | null>(null);
  useEffect(() => {
    let live = true;
    void loadResults().then((r) => live && setRes(r));
    return () => {
      live = false;
    };
  }, []);
  return res;
}

/** The hover line for a shown chance's live record: a lookup by record kind (null until loaded, or when the read holds none). */
export function useTrackRecord(): (kind: string) => string | null {
  const res = useResults();
  return (kind: string) => trackLine(res, kind);
}

const pct = (x: number | null) => (x == null ? "–" : `${Math.round(x * 100)}%`);
const int = (n: number) => n.toLocaleString("en-US");

/** Said against happened per band, as two thin bars (said grey, happened coloured); bands with under 30 rows are left out. */
function Calibration({ bands }: { bands: readonly Band[] }) {
  const solid = bands.filter((b) => b.n >= 30 && b.said != null && b.happened != null);
  if (!solid.length) return <span className="text-muted">too few per band</span>;
  return (
    <span className="inline-flex items-end gap-1.5" role="img" aria-label={solid.map((b) => `said ${pct(b.said)}, happened ${pct(b.happened)} (${b.n})`).join("; ")}>
      {solid.map((b) => (
        <span key={b.lo} className="inline-flex h-8 items-end gap-px" title={`Said ${pct(b.said)}, happened ${pct(b.happened)}, ${int(b.n)} graded`}>
          <span className="w-1.5 bg-muted/50" style={{ height: `${Math.max(2, (b.said as number) * 32)}px` }} />
          <span className="w-1.5 bg-primary" style={{ height: `${Math.max(2, (b.happened as number) * 32)}px` }} />
        </span>
      ))}
    </span>
  );
}

const TONE = { better: "text-up", worse: "text-down", close: "text-fg", few: "text-muted" } as const;

export function Models8Scorecard() {
  const res = useResults();
  const rows = res ? scorecardRows(res) : [];
  // tabs36: on a phone each row is a card of about 200 px, and the eight chances plus the ranges made this table 2,496 px
  // of Track record's 13,021 (live check 51334381440). A phone starts with the first 4 (the lead line above already
  // gives the count that beat, lost and were too few), then "Show all"; a computer draws every row.
  const { rowClass, more } = usePhoneRows(4, rows.length + (res?.ranges.length ?? 0), "chances and ranges");
  if (!res) return null;
  const asOf = (res.readAt ?? "").slice(0, 16).replace("T", " ");
  return (
    <section id="how-good-are-our-predictions" className="border-t border-border px-4 py-3" aria-label="How good are our predictions?">
      <p className="text-sm font-medium">How good are our predictions?</p>
      {/* tabs34: the answer first, from the rows' own standings; the table under it says which and by how much. */}
      <p className="text-sm" data-m8-lead="">{scorecardLead(rows)}</p>
      <p className="max-w-3xl text-xs text-muted">
        Each chance the site shows, against the simplest figure it has to beat, on rows graded after their outcome. A lower miss score is better. One read, {asOf} UTC; <TestLink id="2026-12-23-models8-live-scorecard-read">how it was read</TestLink>. A registered test keeps its own verdict.
      </p>
      <WideTable className="mt-2 overflow-x-auto" ariaLabel="How good are our predictions?">
        <table className="w-full text-left text-xs">
          <thead className="uppercase tracking-wider text-muted">
            <tr>
              <th className="py-1 pr-3 font-medium">Chance</th>
              <th className="py-1 pr-3 font-medium">Against the figure it has to beat</th>
              <th className="py-1 pr-3 text-right font-medium">Graded</th>
              <th className="py-1 pr-3 text-right font-medium">Miss score, ours vs that figure</th>
              <th className="py-1 pr-3 font-medium">Said vs happened</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => {
              const s = standing(r);
              const gap = worstGap(r.bands);
              return (
                <tr key={r.kind} className={`border-t border-border align-top ${rowClass(i)}`} data-m8-row={r.kind}>
                  <td className="py-1.5 pr-3">{r.name}</td>
                  {/* tabs38: the standing already names the figure ("the exchange's price has been closer"); the cell said it twice
                      on a phone (key shot track-record-scorecard@phone, run 51508659654). Only "too few to tell" needs the name. */}
                  <td className={`py-1.5 pr-3 ${TONE[s.word]}`}>{s.word === "few" ? `${r.baseline}: ${s.text}` : s.text}</td>
                  <td className="py-1.5 pr-3 text-right font-mono">{int(r.n)}<span className="block text-muted">{r.from} to {r.to}</span></td>
                  <td className="py-1.5 pr-3 text-right font-mono">{r.brier ? `${r.brier.model.toFixed(3)} vs ${r.brier.baseline.toFixed(3)}` : "–"}</td>
                  <td className="py-1.5 pr-3"><Calibration bands={r.bands} />{gap != null && <span className="block text-muted">widest gap {Math.round(gap)} points</span>}</td>
                </tr>
              );
            })}
            {res.ranges.map((g, k) => (
              <tr key={`${g.model}-${g.horizon}`} className={`border-t border-border align-top ${rowClass(rows.length + k)}`}>
                <td className="py-1.5 pr-3">Range said to hold {Math.round(g.stated * 100)} in 100 ({g.model}, {g.horizon})</td>
                <td className="py-1.5 pr-3 text-muted">{g.n < 100 ? `too few to tell (${g.periods} period${g.periods === 1 ? "" : "s"})` : `${g.periods} periods`}</td>
                <td className="py-1.5 pr-3 text-right font-mono">{int(g.n)}</td>
                <td className="py-1.5 pr-3 text-right font-mono" colSpan={2}>{g.held == null ? "–" : `held ${Math.round(g.held * 100)} in 100`}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </WideTable>
      {more}
      <p className="mt-3 text-xs font-medium">Upgrades tried this round (judged once on 2026-12-15 to 2026-12-22, fitted on the days before)</p>
      <ul className="mt-1 space-y-1 text-xs">
        {challengerLines(res).map((c) => (
          <li key={c.id}>
            <span className="font-medium">{c.name}</span>: <span className={c.verdict === "passed" ? "text-up" : "text-muted"}>{c.verdict}</span>. {c.line} <TestLink id={c.id}>its test</TestLink>
          </li>
        ))}
      </ul>
    </section>
  );
}
