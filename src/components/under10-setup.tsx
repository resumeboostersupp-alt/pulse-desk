// The wide Under $10 list's setup parts, risk flags, screens and drawer summary (u10explode stage B, 2026-12-13).
// Rules: src/lib/under10-setup.ts; register 2026-12-13-under10-setup-forward (family rules
// 2026-12-12-u10explode-ground-rules). Every part, count, flag and screen is untested and says so. Written in three
// parts (what it says, what it means, how much to trust it) so the plain-reading kit can wrap it. Not advice.
import { useMemo } from "react";
import { useServerFn } from "@tanstack/react-start";
import { loadUnder10Setup, type SetupLoad } from "@/lib/under10-setup.functions";
import {
  PART_LABEL, PART_RULE, SCREENS, SENTIMENT_SLOT, SETUP_FIRST_DAY, SETUP_ID, SETUP_RULES_ID,
  countLine, inputsOf, screenCounts, setupLine, setupNoteLine, setupOf, setupTallyLine, summaryOf,
  type ScreenKey, type ScreenRow, type Setup, type SetupView,
} from "@/lib/under10-setup";
import type { WideRow } from "@/lib/under10-wide";
import { useStoredRead } from "@/components/ui/stored-copy";
import { ReadFailed } from "@/components/ui/states";
import { Pill } from "@/components/ui/pill";
import { SymbolCatalystTypeChip } from "@/components/catalyst-id-chips";
import { AMBER } from "@/components/growth-row";
import { Plain } from "@/components/plain/plain";

export function useSetupView(): { view: SetupView | null; loading: boolean; unavailable: string | null } {
  const ask = useServerFn(loadUnder10Setup);
  const r = useStoredRead<SetupLoad>("under10-setup", () => ask().catch(() => ({ view: null, unavailable: "The database did not answer." }) as SetupLoad), (load) => !!load.view && !load.unavailable);
  return { view: r.value?.view ?? null, loading: r.loading && !r.value, unavailable: r.value?.unavailable ?? null };
}

/** Each wide row's setup, worked out in the browser from the stored compact inputs (one pass over ~2,100 rows). */
export function useSetups(rows: readonly WideRow[] | undefined, view: SetupView | null): Map<string, ScreenRow> {
  return useMemo(() => {
    const out = new Map<string, ScreenRow>();
    if (!rows || !view) return out;
    for (const r of rows) {
      const inputs = inputsOf(view.rows[r.s]);
      out.set(r.s, { row: r, inputs, setup: setupOf(r, inputs, view.day) });
    }
    return out;
  }, [rows, view]);
}

/** True when the row passes the chosen screen (rows a screen cannot judge are left out while it is on). */
export function passesScreen(x: ScreenRow | undefined, screen: ScreenKey | null): boolean {
  if (!screen) return true;
  if (!x) return false;
  return SCREENS.find((s) => s.key === screen)?.test(x) === true;
}

const STATE_LOOK: Record<string, string> = { for: "text-up", against: "text-down", neutral: "text-muted", unread: "text-muted" };
const STATE_WORD: Record<string, string> = { for: "for", against: "against", neutral: "neutral", unread: "not read" };

/** The screens bar: one click each, with how many match and how many it could not judge. */
export function SetupScreens({ setups, screen, onScreen, view }: { setups: Map<string, ScreenRow>; screen: ScreenKey | null; onScreen: (k: ScreenKey | null) => void; view: SetupView | null }) {
  const counts = useMemo(() => screenCounts([...setups.values()].filter((x) => !x.row.above)), [setups]);
  if (!view) return null;
  const n = (x: number) => x.toLocaleString("en-US");
  return (
    <div className="mt-3" data-testid="under10-screens">
      <div className="flex flex-wrap items-center gap-1.5 text-xs">
        <span className="text-muted">Screens:</span>
        {SCREENS.map((s) => {
          const c = counts.find((x) => x.key === s.key)!;
          const on = screen === s.key;
          return (
            <button key={s.key} type="button" aria-pressed={on} onClick={() => onScreen(on ? null : s.key)} title={`${s.rule} ${n(c.unjudged)} stocks could not be judged (a part not read) and are left out while it is on. A filter, not a tested list.`} className={`min-h-8 rounded-full border px-2 ${on ? "border-primary bg-primary/15 text-fg" : s.key === "avoid" ? `border-border ${AMBER}` : "border-border text-muted hover:text-fg"}`}>
              {s.label} <span className="font-mono">{n(c.match)}</span>
            </button>
          );
        })}
      </div>
      {screen && (
        <p className="mt-1 text-[11px] text-muted">
          {SCREENS.find((s) => s.key === screen)!.rule} {n(counts.find((x) => x.key === screen)!.unjudged)} stocks could not be judged and are not shown. A filter of stored facts, untested as a signal.
        </p>
      )}
    </div>
  );
}

/** The table cell: the count of parts, and the risk flags that make up the avoid flag. */
export function SetupCell({ x }: { x: ScreenRow | undefined }) {
  if (!x) return <span className="text-muted">–</span>;
  const s = x.setup;
  const avoid = s.flags.filter((f) => f.avoid);
  const title = s.parts.map((p) => `${PART_LABEL[p.key]}: ${STATE_WORD[p.state]} (${p.fact})`).join("\n");
  return (
    <span className="block min-w-[9rem]" title={`${title}\nUntested: a count of stated parts, not a score (${SETUP_ID}).`}>
      <span className="font-mono">
        <span className={s.nFor ? "text-up" : "text-muted"}>{s.nFor} for</span>
        <span className="text-muted"> · </span>
        <span className={s.nAgainst ? "text-down" : "text-muted"}>{s.nAgainst} against</span>
      </span>
      <span className="text-[10px] text-muted"> · {s.nRead} of 6 read</span>
      {avoid.length > 0 && <span className={`block text-[10px] ${AMBER}`}>{avoid.map((f) => f.text).join("; ")}</span>}
    </span>
  );
}

/** The drawer's one screen: what it is, three strongest facts, three biggest risks, the next report, every part. */
export function SetupSummary({ row, x, view, unavailable = null }: { row: WideRow; x: ScreenRow | undefined; view: SetupView | null; unavailable?: string | null }) {
  // tabs34: a failed read said "The setup parts are not built yet".
  if (!view && unavailable) return <ReadFailed what="The setup parts" detail={unavailable} className="text-xs" />;
  if (!view) return <p className="text-xs text-muted">The setup parts are not built yet: they are built on the server from the stored list.</p>;
  if (!x) return null;
  const s: Setup = x.setup;
  const sum = summaryOf(s);
  const report = s.parts.find((p) => p.key === "report")!;
  return (
    <section className="mb-3 rounded-lg border border-border p-3 text-sm" data-testid="under10-setup-summary">
      {/* Simple: the three-part plain line. Detailed keeps the six-part table and the record line. */}
      <Plain line={setupLine(row.s, s, view.tally, SETUP_ID)} compact className="simple-only mb-2" />
      <p className="text-xs text-muted">{row.n}{row.sec ? ` · ${row.sec}` : " · sector not on file"}. The SEC industry line is not stored for this list yet.</p>
      <div className="mt-2 grid gap-3 sm:grid-cols-2">
        <div>
          <p className="text-xs font-semibold">Strongest facts</p>
          {sum.strong.length ? <ul className="mt-1 list-disc pl-4 text-xs">{sum.strong.map((t) => <li key={t}>{t}</li>)}</ul> : <p className="mt-1 text-xs text-muted">No part reads in its favour.</p>}
        </div>
        <div>
          <p className="text-xs font-semibold">Biggest risks</p>
          {sum.risks.length ? <ul className={`mt-1 list-disc pl-4 text-xs ${AMBER}`}>{sum.risks.map((t) => <li key={t}>{t}</li>)}</ul> : <p className="mt-1 text-xs text-muted">None found in what was read ({s.nRead} of 6 parts; filings {x.inputs.filings ? "read" : "not read"}).</p>}
        </div>
      </div>
      <p className="mt-2 text-xs"><span className="font-semibold">Next report: </span>{report.state === "unread" ? "not known" : report.fact} <SymbolCatalystTypeChip symbol={row.s} price={row.p} className="ml-1" /></p>
      <details className="detail-only mt-2 text-xs">
        <summary className="cursor-pointer text-muted">The six parts ({countLine(s)})</summary>
        <table className="mt-1 w-full text-left">
          <tbody>
            {s.parts.map((p) => (
              <tr key={p.key} className="border-b border-border align-top">
                <th scope="row" className="py-1 pr-2 font-medium" title={PART_RULE[p.key]}>{PART_LABEL[p.key]}</th>
                <td className={`py-1 pr-2 ${STATE_LOOK[p.state]}`}>{STATE_WORD[p.state]}</td>
                <td className="py-1 text-muted">{p.fact}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="mt-1 text-muted">{SENTIMENT_SLOT}.</p>
      </details>
      <p className="detail-only mt-2 flex flex-wrap items-center gap-1.5 text-[11px] text-muted">
        <Pill tone="muted" title={`Register ${SETUP_ID}; rules ${SETUP_RULES_ID}`}>untested</Pill>
        A count of stated parts, not a score and not advice. Whether the count means anything is being recorded from {SETUP_FIRST_DAY}: {setupTallyLine(view.tally)}
      </p>
    </section>
  );
}

/** The line under the table: what the parts are, how many were read, and the record. */
export function SetupNote({ view }: { view: SetupView | null }) {
  if (!view) return null;
  const r = view.read;
  const n = (x: number) => x.toLocaleString("en-US");
  return (
    <>
      <Plain line={setupNoteLine(view, SETUP_ID)} compact className="simple-only mt-2" />
      <p className="detail-only mt-2 text-xs text-muted" data-testid="under10-setup-note">
        <span className="font-semibold text-fg">Setup: </span>six parts, each for, against, neutral or not read by a rule written down before any outcome (business, share count, price trend, squeeze fuel, report ahead, insider buying), shown as a count, never blended into one number. Read on {view.day}: price trend for {n(r.trend)} of {n(r.members)} stocks (a year of stored closes), squeeze fuel for {n(r.squeeze)}, a report date or quarter for {n(r.report)}, insider filings for {n(r.insider)}, filing risks for {n(r.filings)}. Volume history is not stored for most stocks, so nothing here says &quot;on volume&quot;. <Pill tone="muted" title={`Register ${SETUP_ID}`}>untested</Pill> {setupTallyLine(view.tally)}
      </p>
    </>
  );
}
