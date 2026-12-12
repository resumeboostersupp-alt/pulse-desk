// "What the evidence says" (insights round, 2026-12-12): one block per stock on its market page, and a one-line count
// on stock pick rows. Each independent family of evidence the site stores, with its reading now, its direction, its
// own test's verdict and its as-of; how many are active and agree; what would change that. Rules in
// src/lib/evidence.ts. Labelled context: whether agreement predicts anything is the registered forward test
// 2026-12-12-confluence-forward, and nothing here says it does.
import { useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { loadEvidence, loadEvidenceCounts, type EvidenceCount, type EvidenceView, type FamilyRow } from "@/lib/evidence.functions";
import { CONFLUENCE_ID, CONTEXT_LABEL, CONTEXT_LINE, EVIDENCE_RULE, FAMILY_IDS, type Lean } from "@/lib/evidence";
import { Pill, type PillTone } from "@/components/ui/pill";
import { Fold } from "@/components/ui/fold";
import { SiteLink, TestLink } from "@/components/ui/site-link";

const LEAN: Record<Lean, { word: string; mark: string; cls: string }> = {
  up: { word: "points up", mark: "▲", cls: "text-up" },
  down: { word: "points down", mark: "▼", cls: "text-down" },
  either: { word: "bigger move, either way", mark: "◆", cls: "text-warn" },
  mixed: { word: "mixed", mark: "◆", cls: "text-warn" },
  quiet: { word: "nothing unusual", mark: "·", cls: "text-muted" },
  unread: { word: "nothing stored", mark: "–", cls: "text-muted" },
};

const badgeTone = (verdict: string): PillTone => (verdict === "passed" ? "up" : verdict === "passed in part" ? "accent" : verdict === "did not pass" ? "down" : "muted");
/** The badge names the family's own test, never the reading: "untested" until that test has an outcome. */
const badgeWord = (verdict: string) => (verdict === "running" || verdict === "not yet run" ? "untested" : `test: ${verdict}`);

function FamilyLine({ f }: { f: FamilyRow }) {
  const look = LEAN[f.lean];
  return (
    <li className="border-t border-border px-4 py-2.5 first:border-t-0" data-evidence-family={f.id}>
      <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
        <span className="font-medium">{f.label}</span>
        <span className={`text-sm ${look.cls}`}><span aria-hidden="true">{look.mark} </span>{look.word}</span>
        <span className="ml-auto"><Pill tone={badgeTone(f.verdict)} title={f.record}>{badgeWord(f.verdict)}</Pill></span>
      </div>
      <p className="mt-0.5 text-sm">{f.text}</p>
      <p className="mt-0.5 text-xs text-muted">
        Record: {f.record} <TestLink id={f.testId}>its test</TestLink>
        {f.asOf ? ` · as of ${f.asOf}` : ""} · <SiteLink to={{ tab: f.tab }}>detail</SiteLink>
      </p>
    </li>
  );
}

export function EvidenceBlockView({ view }: { view: EvidenceView }) {
  const c = view.confluence;
  const t = view.tally;
  return (
    <section className="rounded-xl border border-border bg-surface" data-evidence-block aria-label={`What the evidence says about ${view.symbol}`}>
      <header className="px-4 pt-3">
        <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
          <h3 className="t-label text-muted">What the evidence says</h3>
          <Pill tone="muted" title={CONTEXT_LINE}>context, not a call</Pill>
          {view.day && <span className="text-xs text-muted">after the {view.day} close</span>}
        </div>
        <p className="mt-1 text-base font-medium">{view.headline}</p>
        {c.agree && <p className="mt-0.5 text-sm">{c.agree === "up" ? c.up : c.down} families point {c.agree} and none points the other way.</p>}
        {!view.inUniverse && view.day && <p className="mt-0.5 text-xs text-muted">This stock is not in the nightly scan, so the price family has nothing stored and it is not in the forward record.</p>}
      </header>
      {view.families.length > 0 && <ul className="mt-2">{view.families.map((f) => <FamilyLine key={f.id} f={f} />)}</ul>}
      {view.beside.length > 0 && (
        <div className="border-t border-border px-4 py-2.5">
          <p className="t-label text-muted">Shown beside, not counted</p>
          {view.beside.map((b) => (
            <p key={b.label} className="mt-1 text-sm">
              <span className="font-medium">{b.label}:</span> {b.text} <span className="text-xs text-muted">{b.note}{b.asOf ? ` As of ${b.asOf}.` : ""} <SiteLink to={{ tab: b.tab }}>detail</SiteLink></span>
            </p>
          ))}
        </div>
      )}
      {view.wouldChange.length > 0 && (
        <Fold summary="What would change this reading" className="border-t border-border">
          <ul className="list-disc space-y-1 px-8 pb-3 text-sm">{view.wouldChange.map((w) => <li key={w}>{w}</li>)}</ul>
        </Fold>
      )}
      <p className="border-t border-border px-4 py-2 text-xs text-muted">
        <strong>{CONTEXT_LABEL}.</strong> Whether more active families come before larger moves, and whether agreeing families tell direction, is written down as a forward test (<TestLink id={CONFLUENCE_ID} />): the count is recorded after each close and graded {EVIDENCE_RULE.horizon} sessions later.{" "}
        {t ? `${t.written} ${t.written === 1 ? "session" : "sessions"} written, ${t.graded} graded; nothing is judged before ${EVIDENCE_RULE.judgeAt} counted sessions.` : "No session has been recorded yet."} Each family's badge is its own test's verdict. Not advice.
      </p>
    </section>
  );
}

/** The block for one stock on its market page: one stored read; draws nothing until it has an answer. */
export function EvidenceBlock({ symbol }: { symbol: string }) {
  const read = useServerFn(loadEvidence);
  const [view, setView] = useState<EvidenceView | null>(null);
  useEffect(() => {
    let live = true;
    setView(null);
    read({ data: { symbol } })
      .then((r) => live && setView(r.view))
      .catch(() => live && setView(null));
    return () => {
      live = false;
    };
  }, [symbol, read]);
  if (!view || !view.day) return null;
  return <EvidenceBlockView view={view} />;
}

// ---- pick rows: one line per stock, one request for every row on the page ----

type Waiter = (row: EvidenceCount | null) => void;
let queue: Map<string, Waiter[]> | null = null;
const seen = new Map<string, EvidenceCount | null>();

function ask(symbol: string, load: (symbols: string[]) => Promise<{ rows: EvidenceCount[] }>, done: Waiter) {
  const s = symbol.toUpperCase();
  if (seen.has(s)) return done(seen.get(s) ?? null);
  if (!queue) {
    const mine = (queue = new Map());
    setTimeout(() => {
      queue = null;
      const symbols = [...mine.keys()];
      load(symbols)
        .then((r) => new Map(r.rows.map((x) => [x.symbol, x])))
        .catch(() => new Map<string, EvidenceCount>())
        .then((by) => {
          for (const [sym, waiters] of mine) {
            if (by.size) seen.set(sym, by.get(sym) ?? null);
            for (const w of waiters) w(by.get(sym) ?? null);
          }
        });
    }, 30);
  }
  queue.set(s, [...(queue.get(s) ?? []), done]);
}

/** "Evidence: 2 of 6 families active (1 up, 0 down)" on a stock pick row. Context, never a call. */
export function EvidenceCountLine({ symbol }: { symbol: string }) {
  const read = useServerFn(loadEvidenceCounts);
  const [row, setRow] = useState<EvidenceCount | null>(null);
  useEffect(() => {
    let live = true;
    setRow(null);
    ask(symbol, (symbols) => read({ data: { symbols } }), (r) => live && setRow(r));
    return () => {
      live = false;
    };
  }, [symbol, read]);
  if (!row || row.read === 0) return null;
  return (
    <p className="mt-1 text-xs text-muted" data-evidence-count title={`${row.headline} ${CONTEXT_LINE}`}>
      Evidence families active: <span className="num text-fg">{row.active} of {FAMILY_IDS.length}</span> ({row.up} up, {row.down} down{row.either ? `, ${row.either} size only` : ""}). Context: agreement is not yet tested; the list is on the stock's page.
    </p>
  );
}
