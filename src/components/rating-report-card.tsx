// learn5 item 1: the report card on Research. One table: every BUY and SELL rating the site shows, each from its own
// graded forward record only, with the date its figures are from. Under its registered minimum a rating says "too few
// graded yet" with the count. A rating that shows a chance adds its calibration: the chance shown beside how often it
// came true, in bands. Read from one stored row; nothing is worked out here.
import { useEffect, useState, type CSSProperties } from "react";
import { useServerFn } from "@tanstack/react-start";
import { loadReportCard, type ReportCardAnswer } from "@/lib/learn/report-card.functions";
import { BET_KINDS, CARDS, betBoardWords, betOpen, pendingWords, type CardRow, type Group } from "@/lib/learn/report-card";
import { hitHidden } from "@/lib/algo14/no-hit";
import { fmtPct, fmtSigned } from "@/components/ui/format";
import { usePhoneRows } from "@/components/ui/phone-list";
import { learn5Results } from "@/lib/learn/learn5-results";
import { learn5Robust } from "@/lib/learn/learn5-robust-results";
import { learn5Lines, robustLine } from "@/lib/learn/learn5-words";
import { learn6Challenger, learn6Screened } from "@/lib/learn/learn6-arms";
import { learn8Bases, learn8Edges, learn8Ties } from "@/lib/learn/learn8-arms";
import { learn8Lines } from "@/lib/learn/learn8-words";
import { learn6Lines } from "@/lib/learn/learn6-words";

const pc = (x: number | null, d = 0) => (x == null ? "–" : `${(x * 100).toFixed(d)}%`);
const signed = (x: number | null, bets: boolean) => (x == null ? "–" : bets ? fmtSigned(x * 100, 1, "¢") : fmtPct(x, 2));

function Calibration({ r }: { r: CardRow }) {
  if (!r.calibration?.length) return null;
  return (
    <span className="block text-[11px] text-muted" data-card-calibration={r.id}>
      Chance shown vs came true: {r.calibration.map((b) => `${pc(b.shown)} → ${pc(b.realised)} (n=${b.n.toLocaleString("en-US")})`).join(" · ")}
    </span>
  );
}

/** tabs24: how many rows the card will draw for a group (every row when none), so its place is held while it reads. */
export const heldRows = (group?: Group): number => CARDS.filter((c) => !group || c.group === group).length;

/**
 * The card on Sources › Research (every rating), or one group of it: bets9 puts the Bets rows (every kind of BUY, one
 * exchange or both) on Bets › Record, from the same stored row.
 */
export function RatingReportCard({ group, venue }: { group?: Group; venue?: "kalshi" | "polymarket" } = {}) {
  const ask = useServerFn(loadReportCard);
  const [got, setGot] = useState<ReportCardAnswer | null>(null);
  useEffect(() => {
    ask().then(setGot).catch(() => setGot({ card: null, unavailable: "The store could not be reached just now." }));
  }, [ask]);
  const bets = group === "Bets";
  // bets10 item 5: the Bets card used to draw one line while it read, then its table pushed the Strategy view below off
  // the screen (Bets › Record on a phone: 0.30 of layout shift, live check 2026-12-21). It now draws its frame at once,
  // and the table's place is held at about the height of its rows (BET_KINDS per exchange shown) until they arrive.
  // tabs24: the whole card (Sources › Research) did the same: one line, then about 1,850 px of table that pushed
  // "Upgrades tested this round" off the screen (0.43 wide, 0.40 phone, live check 50734319098). It too draws its frame
  // at once and holds its rows' height (every card row; about 5rem a row wide and 6.5rem on a phone, from that check).
  const all = got?.card ?? null;
  const rows = all ? all.rows.filter((r) => (!group || r.group === group) && (!venue || r.id.startsWith(`bets-${venue}-`))) : [];
  const card = all ? { ...all, rows } : null;
  const held = bets ? BET_KINDS.length * (venue ? 1 : 2) : heldRows(group);
  // tabs36: the whole card was 3,174 px of sources/research's 13,000 on a phone (live check 51334381440), so the round's
  // tested upgrades under it began far down. A phone starts with the first 6 ratings, then "Show all"; a computer draws
  // every row. The Bets card (one group) is short and keeps every row.
  const { rowClass, more } = usePhoneRows(bets ? 99 : 6, rows.length, "ratings");
  return (
    <section id={bets ? "bets-report-card" : "report-card"} className="scroll-mt-28 space-y-2 rounded-xl border border-border bg-surface px-4 py-4" data-report-card={group ?? "all"}>
      <h2 className="text-lg font-semibold">{bets ? "Report card: every kind of BUY on this board, from its own live record" : "Report card: every BUY and SELL rating, from its own live record"}</h2>
      <p className="text-xs text-muted">
        {bets
          ? "Each kind of BUY YES / BUY NO the board writes down before the market settles, graded at settlement after fees: how many, how often the side won against the chance its price implied, the mean result a share and its t (clustered by close day), and the price paid against how often it won. Under 100 graded or 20 close days a kind says too few graded yet and gives the count."
          : "Only each rating's own forward record counts here: calls written down before the outcome and graded later after costs. Nothing from a history test. Until a rating has its registered minimum graded, it says too few graded yet and gives the count. The Signal card, Every stock, Opportunities and Best buys rows grade the older, looser stock rule, as registered; the pages now call fewer stocks a BUY."}
      </p>
      {!got ? (
        <p className={`text-sm text-muted ${bets ? "min-h-[calc(var(--card-rows)*7rem)] sm:min-h-[calc(var(--card-rows)*3.75rem)]" : "min-h-[calc(var(--card-rows)*6.5rem)] sm:min-h-[calc(var(--card-rows)*5rem)]"}`} style={{ "--card-rows": held } as CSSProperties} data-card-held={held}>Reading the report card…</p>
      ) : !card ? (
        <p className="text-sm text-muted">{got.unavailable}</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="first-frozen w-full min-w-[640px] text-left text-xs">
            <thead className="text-muted">
              <tr><th className="py-1 pr-2">Rating</th><th className="py-1 pr-2 text-right">Graded</th><th className="py-1 pr-2 text-right">Right</th><th className="py-1 pr-2 text-right">After costs vs benchmark</th><th className="py-1 pr-2 text-right">t</th><th className="py-1">Figures from</th></tr>
            </thead>
            <tbody>
              {card.rows.map((r, i) => (
                <tr key={r.id} className={`border-t border-border align-top ${rowClass(i)}`} data-card-row={r.id} data-card-too-few={r.tooFew ? "1" : undefined}>
                  <td className="py-1.5 pr-2">
                    <span className="font-medium">{r.group}: {r.name}</span>
                    <span className="block text-[11px] text-muted">{r.horizon}; right means {r.hitMeans}; record {r.registerId} ({r.verdict})</span>
                    {r.describedOnly ? <span className="block text-[11px] text-muted">{r.describedOnly}</span> : null}
                    {r.group === "Bets" ? <span className="block text-[11px] text-muted" data-card-words={r.id}>{betBoardWords(r)}{r.tooFew ? "" : pendingWords(r.pending)}</span> : null}
                    <Calibration r={r} />
                  </td>
                  {r.tooFew ? (
                    <td className="py-1.5 pr-2 text-muted" colSpan={4}>{r.line}</td>
                  ) : (
                    <>
                      <td className="py-1.5 pr-2 text-right">{r.sessions.toLocaleString("en-US")} / {r.names.toLocaleString("en-US")}</td>
                      <td className="py-1.5 pr-2 text-right">{hitHidden(r.registerId, r.verdict) || betOpen(r) ? <span className="text-muted">not tested yet</span> : pc(r.hitRate)}{r.implied != null ? <span className="text-muted"> vs {pc(r.implied)} implied</span> : null}</td>
                      <td className={`py-1.5 pr-2 text-right ${r.mean == null ? "" : r.mean > 0 ? "text-up" : "text-down"}`}>{betOpen(r) ? <span className="text-muted">not judged yet</span> : signed(r.mean, r.group === "Bets")}{betOpen(r) ? "" : r.group === "Bets" ? " a share" : ` vs ${r.benchmark}`}</td>
                      <td className="py-1.5 pr-2 text-right">{r.t == null ? "–" : r.t.toFixed(1)}</td>
                    </>
                  )}
                  <td className="py-1.5 text-muted">{r.lastDay && !r.lastDay.startsWith("s") ? `${r.firstDay} to ${r.lastDay}` : "–"}<span className="block">read {r.asOf.slice(0, 16).replace("T", " ")} UTC</span></td>
                </tr>
              ))}
            </tbody>
          </table>
          {more}
          {card.notes.length ? <p className="mt-1 text-[11px] text-muted">{card.notes.join(" ")}</p> : null}
        </div>
      )}
    </section>
  );
}

/** learn5 stage b on Sources > Research: the refit, the promotion, the recalibration and the best-buy formula, each with
 *  its register id and the verdict its own pass rule gave; figures from the results file only. */
export function Learn5Findings() {
  const extra = robustLine(learn5Robust);
  // Newest round first: learn8, learn6 (2026-12-21), then learn5.
  const lines = [...learn8Lines(learn8Ties, learn8Bases, learn8Edges), ...learn6Lines(learn6Screened, learn6Challenger), ...(extra ? [...learn5Lines(learn5Results), extra] : learn5Lines(learn5Results))];
  return (
    <section id="learn5" className="scroll-mt-28 space-y-2 rounded-xl border border-border bg-surface px-4 py-4" data-learn5>
      <h2 className="text-lg font-semibold">Upgrades tested this round</h2>
      <p className="text-xs text-muted">
        Each was written down before it touched the data, and changes a rating only if its own pass rule says so.{learn5Results && !learn5Results.smoke ? ` Run ${String(learn5Results.generatedAt).slice(0, 10)}.` : ""}
      </p>
      <ul className="space-y-1.5 text-xs">
        {lines.map((l) => (
          <li key={l.id} data-learn5-line={l.id}>
            <span className="font-medium">{l.title}: {l.verdict}.</span> <span className="text-muted">{l.said} Register {l.id}.</span>
          </li>
        ))}
      </ul>
    </section>
  );
}
