// "Do we have an edge? — every test, including the ones that failed" (owner 2026-12-07). Every registered test that put a
// Kalshi or Polymarket price against something, with its verdict read through the ledger, the forward tallies, and
// the site data never yet checked against a price. Display only: no orders, no sizing, no advice.
import { useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { loadPmEdge, type PmEdgeFailed } from "@/lib/pm-edge.functions";
import type { PmEdgeView } from "@/lib/pm-edge.server";
import type { EdgeWord } from "@/lib/pm-edge";
import { Panel, PanelHeader } from "@/components/ui/panel";
import { Fold } from "@/components/ui/fold";
import { usePhoneRows } from "@/components/ui/phone-list";
import { Status } from "@/components/ui/status";
import { fmtSigned, fmtSignedPct } from "@/components/ui/format";
import type { LiveRecord } from "@/lib/outside3/record";
import { FAMILY_WORD } from "@/lib/outside1/ladder";

const isFailed = (x: unknown): x is PmEdgeFailed => x != null && typeof x === "object" && typeof (x as PmEdgeFailed).failed === "string";

const TONE: Record<EdgeWord, string> = {
  passed: "border-up/50 text-up",
  "passed in part": "border-up/40 text-up",
  failed: "border-down/40 text-down",
  "too few to tell": "border-border text-muted",
  void: "border-border text-muted",
  "still collecting": "border-primary/40 text-primary",
  "not yet run": "border-border text-muted",
  descriptive: "border-border text-muted",
  "a rule, not a test": "border-border text-muted",
};

/** The verdict chip used on this table and on the exchange tabs. */
export function EdgeChip({ word }: { word: EdgeWord | "untested — context only" }) {
  const tone = word === "untested — context only" ? "border-border text-muted" : TONE[word];
  return <span className={`inline-flex shrink-0 items-center whitespace-nowrap rounded-full border px-2 py-0.5 text-[11px] font-medium ${tone}`}>{word}</span>;
}

const num = (x: number | null | undefined, d = 3) => (x == null || !Number.isFinite(x) ? "–" : x.toFixed(d));
const pct = (x: number | null | undefined) => fmtSignedPct(x, 1, "–");

export function PmEdgeTable() {
  const read = useServerFn(loadPmEdge);
  const [view, setView] = useState<PmEdgeView | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  // tabs26: a phone starts with the first ten tests (the table stood at 11,573 px there).
  const phone = usePhoneRows(10, view?.rows.length ?? 0, "tests");
  useEffect(() => {
    let live = true;
    read()
      .then((v) => {
        if (!live) return;
        if (isFailed(v)) setFailed(v.failed);
        else {
          setView(v);
          setFailed(null);
        }
      })
      .catch(() => live && setFailed("The edge table could not be read just now."));
    return () => {
      live = false;
    };
  }, [read, attempt]);
  const isPass = (w: EdgeWord) => w === "passed" || w === "passed in part";
  // An edge is a pass against the exchange's own price; a pass between two methods is not one.
  const edges = view ? view.rows.filter((r) => r.vsPrice && isPass(r.word)) : [];
  const methodPasses = view ? view.rows.filter((r) => !r.vsPrice && isPass(r.word)) : [];
  return (
    <Panel label="Do we have an edge?" id="pm-edge">
      <PanelHeader eyebrow="Kalshi and Polymarket · every test" title="Do we have an edge? — every test, including the ones that failed">
        {view ? (
          <>
            {edges.length
              ? `Almost none. Of ${view.rows.length} tests, ${edges.length} beat the exchange's price in some part (${edges.map((r) => r.question.replace(/\?$/, "")).join("; ")}), with the limits written in its row; `
              : `No. None of the ${view.rows.length} tests beat the exchange's price; `}
            {view.counts.failed} failed, {view.counts["still collecting"]} are still collecting and {view.counts["not yet run"]} have not started.
            {methodPasses.length ? ` ${methodPasses.length} passed only against another method, not against the price, so they are no edge over the market.` : ""} Where nothing passed, the price is the best estimate this site has.
          </>
        ) : (
          "Every registered test that put a Kalshi or Polymarket price against something, with what it found."
        )}
      </PanelHeader>
      {failed && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pr-4">
          <Status kind="error">{failed}</Status>
          <button type="button" onClick={() => setAttempt((n) => n + 1)} className="ml-4 min-h-11 rounded-md border border-border px-3 text-sm text-primary">Try again</button>
        </div>
      )}
      {!view && !failed && <Status kind="loading">Reading every test…</Status>}
      {view && (
        <div className="space-y-3 px-3 py-3 sm:px-5">
          <div className="overflow-x-auto">
            {/* tabs37: the question stays in view (at most 10rem on a phone) while the verdict and findings scroll sideways. */}
            <table className="first-frozen w-full min-w-[640px] text-left text-sm">
              <caption className="sr-only">Every prediction-market test, its question, what it was measured against, its verdict and when it decides</caption>
              <thead className="text-xs text-muted">
                <tr className="border-b border-border">
                  <th scope="col" className="py-1.5 pr-3 font-medium">Question</th>
                  <th scope="col" className="py-1.5 pr-3 font-medium">Against</th>
                  <th scope="col" className="py-1.5 pr-3 font-medium">Verdict</th>
                  <th scope="col" className="py-1.5 pr-3 font-medium">What it found</th>
                  <th scope="col" className="py-1.5 font-medium">Settles</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border align-top">
                {view.rows.map((r, i) => (
                  <tr key={r.id} className={phone.rowClass(i)}>
                    <td className="py-2 pr-3 max-sm:max-w-[10rem]">
                      <span className="block">{r.question}</span>
                      <span className="font-mono text-[11px] text-muted">{r.id}</span>
                    </td>
                    <td className="py-2 pr-3 text-muted">{r.against}{r.vsPrice ? "" : <span className="block text-[11px]">two methods compared, not the price</span>}</td>
                    <td className="py-2 pr-3"><EdgeChip word={r.word} /></td>
                    <td className="max-w-md py-2 pr-3 text-xs text-muted">{r.said ?? "–"}</td>
                    <td className="py-2 text-xs text-muted">{r.settles}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {phone.more}
          <Fold inset summary="Forward: each outside source against the quote, a day before the close" hint={`${view.forward.families.length} sources · from ${view.forward.from.slice(0, 10)}`}>
            <div className="space-y-2 px-3 py-2 text-sm">
              {view.forward.failed ? <p className="text-muted">{view.forward.failed}</p> : null}
              {view.forward.families.length ? (
                <div className="overflow-x-auto">
                  <table className="first-frozen w-full min-w-[560px] text-left text-xs">
                    <thead className="text-muted">
                      <tr className="border-b border-border">
                        <th scope="col" className="py-1 pr-2 font-medium">Source</th>
                        <th scope="col" className="py-1 pr-2 text-right font-medium">Settled questions</th>
                        <th scope="col" className="py-1 pr-2 text-right font-medium">Log loss: source / quote</th>
                        <th scope="col" className="py-1 pr-2 font-medium text-right">Paper trades after fee</th>
                        <th scope="col" className="py-1 font-medium">State</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border font-mono">
                      {view.forward.families.map((f) => (
                        <tr key={f.family}>
                          <td className="py-1 pr-2 font-sans">{f.family}</td>
                          <td className="py-1 pr-2 text-right">{f.events} of 100 ({f.rows} written)</td>
                          <td className="py-1 pr-2 text-right">{num(f.sourceLoss)} / {num(f.midLoss)}{f.gapT != null ? ` (t ${f.gapT.toFixed(1)})` : ""}</td>
                          <td className="py-1 pr-2 text-right">{f.trades ? `${f.trades}: ${pct(f.tradeMean)} a dollar${f.tradeT != null ? `, t ${f.tradeT.toFixed(1)}` : ""}` : "–"}</td>
                          <td className="py-1 font-sans">{f.verdict}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <p className="text-muted">– Nothing to score yet: this record reads only rows written from {view.forward.from.slice(0, 10)} that sit 12 to 36 hours before their question's close.</p>
              )}
              <p className="text-xs text-muted">Register {view.forward.id}: per source, the reading nearest 24 hours before the close; log loss against the quote's middle at that moment; a paper trade at the real ask when the gap after the fee is 5 points or more. Decides nothing until a source has 100 settled questions; the bar is 3 standard errors because it is looked at daily.</p>
            </div>
          </Fold>
          {view.outside && (
            <Fold inset summary="Forward: the 2 December outside-source record, by source" hint={`${view.outside.sources.length} sources${view.outside.since ? ` since ${view.outside.since}` : ""}`}>
              <div className="overflow-x-auto px-3 py-2">
                <table className="w-full min-w-[520px] text-left text-xs">
                  <thead className="text-muted">
                    <tr className="border-b border-border">
                      <th scope="col" className="py-1 pr-2 font-medium">Source</th>
                      <th scope="col" className="py-1 pr-2 font-medium text-right">Settled blocks</th>
                      <th scope="col" className="py-1 pr-2 font-medium text-right">Mean a dollar (t)</th>
                      <th scope="col" className="py-1 pr-2 font-medium">Log loss: source / quote</th>
                      <th scope="col" className="py-1 font-medium">State</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border font-mono">
                    {view.outside.sources.map((s) => (
                      <tr key={s.source}>
                        <td className="py-1 pr-2 font-sans">{s.name}</td>
                        <td className="py-1 pr-2 text-right">{s.blocks} of {view.outside!.needed}</td>
                        <td className="py-1 pr-2 text-right">{s.entries ? `${pct(s.mean)} (${s.t.toFixed(1)})` : "–"}</td>
                        <td className="py-1 pr-2">{num(s.sourceLoss)} / {num(s.priceLoss)}</td>
                        <td className="py-1 font-sans">{s.verdict}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Fold>
          )}
          {view.live ? <LiveRecordFold live={view.live} /> : null}
          <Fold inset summary="Site data beside a price: what has been tested" hint={`${view.pairs.filter((p) => p.status === "not testable yet").length} not testable yet`}>
            <ul className="divide-y divide-border px-3 py-1 text-sm">
              {view.pairs.map((p) => (
                <li key={p.data} className="py-1.5">
                  <span className="block"><span className="font-medium">{p.data}</span> <span className="text-muted">vs {p.contracts}</span></span>
                  <span className="text-xs text-muted">{p.status}{p.tests.length ? ` · ${p.tests.join(", ")}` : ""}{p.note ? ` · ${p.note}` : ""}</span>
                </li>
              ))}
            </ul>
          </Fold>
          <p className="text-xs text-muted">Every verdict is read from the test's own results file or forward record (the same ledger as the Tests tab), never typed in. "Failed" means the test's registered bar was not met; a near miss is still a fail. Nothing here places an order, sizes a stake or advises anyone. Read {new Date(view.readAt).toLocaleString("en-US", { timeZone: "America/New_York", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })} ET.</p>
        </div>
      )}
    </Panel>
  );
}

const VIEW_WORD = { a: "Another venue or forecast", c: "Base rate", d: "Even split" } as const;

/** outside3 (register 2026-12-22-outside3-live-record-display): the outside views' daily record, per view and kind of question. */
function LiveRecordFold({ live }: { live: LiveRecord }) {
  const shown = live.cells.filter((c) => c.events > 0 || c.family === "all");
  const span = live.first ? (live.first === live.last ? `on ${live.first}` : `${live.first} to ${live.last}`) : "no rows yet";
  return (
    <Fold inset summary="Forward: each outside view's daily record, by kind of question" hint={`${live.rows.toLocaleString("en-US")} marks · ${span}`}>
      <div className="space-y-2 px-3 py-2 text-sm">
        <div className="overflow-x-auto">
          <table className="first-frozen w-full min-w-[560px] text-left text-xs">
            <caption className="sr-only">Each outside view's forward record: events marked, events settled, the dates, and whether there are enough to tell</caption>
            <thead className="text-muted">
              <tr className="border-b border-border">
                <th scope="col" className="py-1 pr-2 font-medium">View</th>
                <th scope="col" className="py-1 pr-2 font-medium">Kind of question</th>
                <th scope="col" className="py-1 pr-2 font-medium text-right">Settled of marked</th>
                <th scope="col" className="py-1 pr-2 font-medium text-right">First marked</th>
                <th scope="col" className="py-1 font-medium">State</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border font-mono">
              {shown.map((c) => (
                <tr key={`${c.rung}|${c.family}`}>
                  <td className="py-1 pr-2 font-sans">{VIEW_WORD[c.rung]}</td>
                  <td className="py-1 pr-2 font-sans">{c.family === "all" ? "All" : FAMILY_WORD[c.family]}</td>
                  <td className="py-1 pr-2 text-right">{c.settled.toLocaleString("en-US")} of {c.events.toLocaleString("en-US")}</td>
                  <td className="py-1 pr-2 text-right">{c.first ? (c.first === c.last ? c.first : `${c.first} to ${c.last}`) : "–"}</td>
                  <td className="py-1 font-sans">{c.state === "running" && c.running ? `running: ${fmtSigned(c.running.diff, 4)} Brier against the market, not the verdict` : c.state}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="text-xs text-muted">Register 2026-12-22-outside1-ladder-forward: once a day each open bet's outside views beside its price, each bet counted once at its first mark, graded when it settles. "Too few to tell" until a view has 300 settled bets from 50 questions in that kind of question; judged once on {live.judgeOn}, again only for cells then too small on {live.lastOn}. Even splits are a floor and are never scored.{live.later.rows ? ` ${live.later.rows.toLocaleString("en-US")} marks written by a later ladder version (${live.later.events.toLocaleString("en-US")} bets) are graded on their own.` : ""}</p>
      </div>
    </Fold>
  );
}
